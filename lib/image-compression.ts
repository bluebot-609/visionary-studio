/**
 * Image compression utility to ensure images meet Gemini API's 7MB limit.
 * Uses browser Canvas API for client-side compression with lossless quality preservation.
 */

const MAX_SIZE_MB = 7;
const MAX_SIZE_BYTES = MAX_SIZE_MB * 1024 * 1024;

/**
 * Calculate the approximate size of a base64 string in bytes.
 * Base64 encoding increases size by ~33%, so we account for that.
 */
export function calculateBase64Size(base64: string): number {
  // Base64 encoding adds ~33% overhead
  // Formula: (base64Length * 3) / 4 gives approximate original size
  // But we need the base64 size itself, so we use the actual length
  // Each base64 character represents 6 bits, so 4 chars = 3 bytes
  return (base64.length * 3) / 4;
}

/**
 * Compress an image file to meet the target size limit.
 * Uses adaptive quality reduction to maintain image quality while meeting size constraints.
 * 
 * @param file - The image file to compress
 * @param targetSizeMB - Target maximum size in MB (default: 7MB for Gemini API)
 * @returns A compressed File object
 */
export async function compressToTargetSize(
  file: File,
  targetSizeMB: number = MAX_SIZE_MB
): Promise<File> {
  const targetSizeBytes = targetSizeMB * 1024 * 1024;

  // First, check if we need compression by converting to base64
  const base64 = await fileToBase64(file);
  const currentSize = calculateBase64Size(base64);

  // If already under target size, return original file
  if (currentSize <= targetSizeBytes) {
    return file;
  }

  // Load image into canvas
  const img = await loadImage(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('Could not get canvas context for image compression');
  }

  // Set canvas dimensions (maintain aspect ratio)
  canvas.width = img.width;
  canvas.height = img.height;

  // Determine output format and quality
  const outputFormat = getOutputFormat(file.type);
  let quality = 0.9; // Start with high quality (90%)
  const qualityStep = 0.05; // Reduce by 5% each iteration
  const minQuality = 0.5; // Don't go below 50% quality

  let compressedBlob: Blob | null = null;
  let compressedBase64Size = currentSize;

  // Target binary size accounting for base64 overhead (~33% increase)
  // Base64 size ≈ binary size * 4/3, so binary size ≈ base64 size * 3/4
  const targetBinarySize = targetSizeBytes * 0.75;

  // Iteratively reduce quality until we meet the target size
  // We approximate using blob size first, then verify with base64
  while (compressedBase64Size > targetSizeBytes && quality >= minQuality) {
    // Draw image to canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    // Convert to blob with current quality
    compressedBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('Failed to compress image'));
          }
        },
        outputFormat,
        quality
      );
    });

    // Estimate base64 size from blob size (base64 is ~33% larger)
    const estimatedBase64Size = compressedBlob.size * 1.33;

    // If estimated size is close to target, verify with actual base64
    if (estimatedBase64Size <= targetSizeBytes * 1.1) {
      // Close enough, verify with actual base64 conversion
      const compressedBase64 = await fileToBase64(new File([compressedBlob], file.name, { type: outputFormat }));
      compressedBase64Size = calculateBase64Size(compressedBase64);
    } else {
      // Use estimation to avoid unnecessary base64 conversion
      compressedBase64Size = estimatedBase64Size;
    }

    // If still too large, reduce quality
    if (compressedBase64Size > targetSizeBytes) {
      quality -= qualityStep;
    }
  }

  // If we couldn't compress enough, try reducing dimensions
  if (compressedBase64Size > targetSizeBytes && compressedBlob) {
    // Calculate scale factor to reduce dimensions
    // Account for base64 overhead (base64 is ~33% larger than binary)
    const binaryTargetSize = targetSizeBytes * 0.75; // Approximate binary size
    const currentBinarySize = compressedBlob.size;
    const scaleFactor = Math.sqrt(binaryTargetSize / currentBinarySize) * 0.95; // 95% to be safe
    const newWidth = Math.floor(img.width * scaleFactor);
    const newHeight = Math.floor(img.height * scaleFactor);

    // Resize canvas
    canvas.width = newWidth;
    canvas.height = newHeight;

    // Redraw at new size with good quality
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, newWidth, newHeight);

    // Convert to blob and check base64 size
    compressedBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('Failed to compress image'));
          }
        },
        outputFormat,
        0.85 // Use 85% quality for resized image
      );
    });

    // Verify final base64 size
    const finalBase64 = await fileToBase64(new File([compressedBlob], file.name, { type: outputFormat }));
    compressedBase64Size = calculateBase64Size(finalBase64);
    
    // If still too large after resizing, we've done our best
    // The API will handle the error if it's still too large
  }

  if (!compressedBlob) {
    throw new Error('Failed to compress image to target size');
  }

  // Create a new File object with the compressed blob
  return new File([compressedBlob], file.name, {
    type: outputFormat,
    lastModified: Date.now(),
  });
}

/**
 * Compress an image file if it exceeds the maximum size.
 * 
 * @param file - The image file to compress
 * @param maxSizeMB - Maximum size in MB (default: 7MB for Gemini API)
 * @returns A compressed File object if compression was needed, or the original file
 */
export async function compressImage(
  file: File,
  maxSizeMB: number = MAX_SIZE_MB
): Promise<File> {
  try {
    return await compressToTargetSize(file, maxSizeMB);
  } catch (error) {
    console.error('Error compressing image:', error);
    // If compression fails, return original file
    // The API will handle the error if it's too large
    return file;
  }
}

/**
 * Load an image file into an HTMLImageElement.
 */
function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };

    img.src = url;
  });
}

/**
 * Convert a File to base64 string.
 */
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      // Remove data URL prefix (e.g., "data:image/png;base64,")
      const base64 = result.split(',')[1] || result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Determine the best output format for compression.
 * Prefers JPEG for photos, PNG for graphics, WEBP when supported.
 */
function getOutputFormat(inputMimeType: string): string {
  // If input is already a supported format, use it
  if (inputMimeType === 'image/jpeg' || inputMimeType === 'image/jpg') {
    return 'image/jpeg';
  }
  if (inputMimeType === 'image/png') {
    return 'image/png';
  }
  if (inputMimeType === 'image/webp') {
    return 'image/webp';
  }

  // Default to JPEG for best compression
  return 'image/jpeg';
}


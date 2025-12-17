/**
 * Maps technical error messages to user-friendly, layman-friendly error messages.
 * This ensures users see clear, actionable error messages instead of technical jargon.
 */

export interface ErrorMapping {
  pattern: RegExp | string;
  message: string;
}

const errorMappings: ErrorMapping[] = [
  // Authentication errors
  {
    pattern: /unauthorized|authentication|auth.*failed/i,
    message: "Please sign in to continue.",
  },
  {
    pattern: /forbidden|access.*denied/i,
    message: "You don't have permission to perform this action.",
  },

  // Credit errors
  {
    pattern: /insufficient.*credit|not.*enough.*credit/i,
    message: "You don't have enough credits. Please purchase more credits to generate images.",
  },
  {
    pattern: /credit.*required|need.*credit/i,
    message: "Credits are required for this action. Please purchase credits to continue.",
  },

  // API configuration errors
  {
    pattern: /GEMINI_API_KEY|api.*key.*not.*set|environment.*variable/i,
    message: "Service configuration error. Please contact support.",
  },
  {
    pattern: /api.*key.*invalid|invalid.*api.*key/i,
    message: "Service configuration error. Please contact support.",
  },

  // Image generation errors
  {
    pattern: /failed.*to.*generate|generation.*failed|couldn.*t.*create/i,
    message: "We couldn't create your image. Please try again or contact support if the problem persists.",
  },
  {
    pattern: /request.*blocked|blocked.*request|safety.*rating/i,
    message: "Your request couldn't be processed. Please try different settings or contact support.",
  },
  {
    pattern: /no.*image.*returned|image.*not.*generated/i,
    message: "The image generation didn't complete. Please try again.",
  },

  // File/image errors
  {
    pattern: /image.*too.*large|file.*too.*large|exceeds.*size|size.*limit/i,
    message: "Image is too large. Please use a smaller image or compress it.",
  },
  {
    pattern: /invalid.*image|unsupported.*format|image.*format/i,
    message: "The image format is not supported. Please use PNG, JPEG, or WEBP format.",
  },
  {
    pattern: /product.*image.*required|image.*required/i,
    message: "Please upload a product image to continue.",
  },

  // Network errors
  {
    pattern: /network.*error|connection.*failed|fetch.*failed|network.*request.*failed/i,
    message: "Connection problem. Please check your internet and try again.",
  },
  {
    pattern: /timeout|request.*timeout|timed.*out/i,
    message: "The request took too long. Please try again.",
  },

  // Rate limiting
  {
    pattern: /rate.*limit|too.*many.*request|quota.*exceeded/i,
    message: "Too many requests. Please wait a moment and try again.",
  },

  // Generic API errors
  {
    pattern: /server.*error|internal.*error|500/i,
    message: "Something went wrong on our end. Please try again later.",
  },
  {
    pattern: /bad.*request|invalid.*request|400/i,
    message: "Invalid request. Please check your input and try again.",
  },
  {
    pattern: /not.*found|404/i,
    message: "The requested resource was not found.",
  },

  // Concept generation errors
  {
    pattern: /failed.*to.*generate.*concept|concept.*generation.*failed/i,
    message: "We couldn't generate creative concepts. Please try again.",
  },
  {
    pattern: /ai.*failed.*to.*generate/i,
    message: "The AI couldn't process your request. Please try again.",
  },
];

/**
 * Converts a technical error message to a user-friendly message.
 * @param error - The error message or Error object
 * @returns A user-friendly error message
 */
export function getUserFriendlyError(error: string | Error | unknown): string {
  // Extract error message
  let errorMessage = "";
  if (typeof error === "string") {
    errorMessage = error;
  } else if (error instanceof Error) {
    errorMessage = error.message;
  } else if (error && typeof error === "object" && "message" in error) {
    errorMessage = String(error.message);
  } else {
    errorMessage = String(error);
  }

  // Try to match against known error patterns
  for (const mapping of errorMappings) {
    if (typeof mapping.pattern === "string") {
      if (errorMessage.toLowerCase().includes(mapping.pattern.toLowerCase())) {
        return mapping.message;
      }
    } else {
      // RegExp pattern
      if (mapping.pattern.test(errorMessage)) {
        return mapping.message;
      }
    }
  }

  // If no match found, return a generic friendly message
  return "Something went wrong. Please try again or contact support if the problem persists.";
}

/**
 * Converts an API error response to a user-friendly message.
 * Handles both error objects and error strings from API responses.
 */
export function getApiErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    // Check for common API error response formats
    if ("error" in error && typeof error.error === "string") {
      return getUserFriendlyError(error.error);
    }
    if ("message" in error && typeof error.message === "string") {
      return getUserFriendlyError(error.message);
    }
    if ("details" in error && typeof error.details === "string") {
      return getUserFriendlyError(error.details);
    }
  }

  return getUserFriendlyError(error);
}


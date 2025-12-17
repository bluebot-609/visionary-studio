import { NextRequest, NextResponse } from 'next/server';
import { generateCreativeConcepts } from '../../../../services/geminiService';
import { createClient } from '@/lib/supabase-server';
import { getApiErrorMessage } from '@/lib/error-messages';
import type { UploadedFile, ShotType } from '../../../../types';

const fileToImageData = (file: UploadedFile) => {
  return {
    mimeType: file.type,
    data: file.base64,
  };
};

export async function POST(request: NextRequest) {
  try {
    // Get authenticated user
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: getApiErrorMessage('Unauthorized') },
        { status: 401 }
      );
    }

    const body = await request.json() as {
      productImage: UploadedFile;
      theme?: string;
      prompt?: string;
      isProMode?: boolean;
      autoGenerateText?: boolean;
      shotType?: ShotType;
    };

    if (!body.productImage) {
      return NextResponse.json(
        { error: getApiErrorMessage('Product image is required') },
        { status: 400 }
      );
    }

    const imageData = fileToImageData(body.productImage);
    const concepts = await generateCreativeConcepts(
      imageData,
      body.theme,
      body.prompt,
      body.isProMode ?? false,
      body.autoGenerateText ?? false,
      body.shotType || 'product',
    );

    return NextResponse.json({ concepts });
  } catch (error) {
    console.error('Error in /api/ai/concepts:', error);
    const userFriendlyError = getApiErrorMessage(error);
    return NextResponse.json(
      { error: userFriendlyError },
      { status: 500 }
    );
  }
}

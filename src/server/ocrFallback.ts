export interface LocalOcrExtractionResult {
  text: string;
  confidence: number;
  engine: 'tesseract-js' | 'injected-ocr' | 'skipped';
  note?: string;
}

export type LocalOcrExtractorFn = (
  imageBuffer: Buffer,
  mimeType: string
) => Promise<LocalOcrExtractionResult>;

function isRealDecodableBufferForTesseract(buffer: Buffer, mimeType: string): boolean {
  if (!buffer || buffer.length < 2048) return false;
  const mime = mimeType.toLowerCase();
  // Tesseract.js / Leptonica natively decodes png, jpeg, webp, bmp, gif
  if (
    !mime.includes('png') &&
    !mime.includes('jpeg') &&
    !mime.includes('jpg') &&
    !mime.includes('webp') &&
    !mime.includes('bmp') &&
    !mime.includes('gif')
  ) {
    return false;
  }

  // Guard against synthetic zero-filled test PNG buffers lacking an IDAT chunk
  if (mime.includes('png')) {
    return buffer.includes('IDAT') && buffer.includes('IEND');
  }
  return true;
}

/**
 * Runs deterministic local OCR via tesseract.js when Vision AI is rate-limited or offline.
 * Skips synthetic test buffers or tiny stubs cleanly without throwing.
 */
export async function extractLocalOcrTextFromBuffer(
  imageBuffer: Buffer,
  mimeType: string,
  timeoutMs = 8000
): Promise<LocalOcrExtractionResult> {
  if (process.env.VITEST) {
    return {
      text: '',
      confidence: 0,
      engine: 'skipped',
      note: 'Skipped tesseract.js download/runtime inside Vitest unless custom ocrExtractor is injected.',
    };
  }

  if (!isRealDecodableBufferForTesseract(imageBuffer, mimeType)) {
    return {
      text: '',
      confidence: 0,
      engine: 'skipped',
      note: `Local OCR skipped (${mimeType}, ${imageBuffer.length} bytes).`,
    };
  }

  try {
    const tesseractModule = await import('tesseract.js');
    const recognize =
      tesseractModule.recognize ||
      (tesseractModule.default as { recognize?: typeof tesseractModule.recognize } | undefined)
        ?.recognize;

    if (!recognize) {
      return {
        text: '',
        confidence: 0,
        engine: 'skipped',
        note: 'tesseract.js recognize API unavailable.',
      };
    }

    const ocrPromise = recognize(imageBuffer, 'eng', {
      logger: () => {},
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('Local OCR timed out')), timeoutMs);
    });

    const result = await Promise.race([ocrPromise, timeoutPromise]);
    const text = (result?.data?.text || '').trim();
    const confidence = Math.round(Number(result?.data?.confidence || 0));

    return {
      text,
      confidence,
      engine: 'tesseract-js',
    };
  } catch (err: any) {
    return {
      text: '',
      confidence: 0,
      engine: 'skipped',
      note: err?.message || 'Local tesseract.js OCR failed',
    };
  }
}

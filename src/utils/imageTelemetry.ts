import { ImageTelemetry, ScanQualityStatus } from '../types/metrology';

export interface OpticalQualityInput {
  brightnessMean?: number;
  contrastStdDev?: number;
  sharpnessScore?: number;
  glarePercent?: number;
  motionBlurRisk?: boolean;
}

/**
 * Inspects image buffer binary headers (PNG, JPEG, WebP, GIF) to extract dimensions,
 * byte size, and bytes-per-pixel compression ratio without requiring native image libraries.
 */
export function inspectImageBufferTelemetry(
  buffer: Buffer,
  mimeType: string
): ImageTelemetry {
  const byteSize = buffer.length;
  let width: number | null = null;
  let height: number | null = null;

  try {
    // PNG: 8-byte signature + IHDR chunk (width at 16, height at 20)
    if (
      byteSize >= 24 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      width = buffer.readUInt32BE(16);
      height = buffer.readUInt32BE(20);
    }
    // GIF: GIF87a / GIF89a
    else if (
      byteSize >= 10 &&
      buffer[0] === 0x47 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46
    ) {
      width = buffer.readUInt16LE(6);
      height = buffer.readUInt16LE(8);
    }
    // JPEG: SOI (0xFF 0xD8) -> scan for SOFn marker
    else if (byteSize >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2;
      while (offset + 8 < byteSize) {
        if (buffer[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buffer[offset + 1];
        // Skip padding 0xFF bytes
        if (marker === 0xff) {
          offset++;
          continue;
        }
        // Standalone markers (RST, SOI, EOI, TEM)
        if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
          offset += 2;
          continue;
        }
        if (offset + 3 >= byteSize) break;
        const segmentLength = buffer.readUInt16BE(offset + 2);
        const isSofMarker =
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf);
        if (isSofMarker && offset + 8 < byteSize) {
          height = buffer.readUInt16BE(offset + 5);
          width = buffer.readUInt16BE(offset + 7);
          break;
        }
        if (segmentLength < 2) break;
        offset += 2 + segmentLength;
      }
    }
    // WebP: RIFF....WEBP
    else if (
      byteSize >= 30 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
      const chunkHeader = buffer.toString('ascii', 12, 16);
      if (chunkHeader === 'VP8 ' && byteSize >= 30) {
        width = buffer.readUInt16LE(26) & 0x3fff;
        height = buffer.readUInt16LE(28) & 0x3fff;
      } else if (chunkHeader === 'VP8L' && byteSize >= 25) {
        const bits = buffer.readUInt32LE(21);
        width = (bits & 0x3fff) + 1;
        height = ((bits >> 14) & 0x3fff) + 1;
      } else if (chunkHeader === 'VP8X' && byteSize >= 30) {
        width = 1 + buffer.readUIntLE(24, 3);
        height = 1 + buffer.readUIntLE(27, 3);
      }
    }
    // AVIF / HEIF (ISO BMFF container: ftyp + ispe display dimensions box)
    else if (
      byteSize >= 24 &&
      buffer.toString('ascii', 4, 8) === 'ftyp' &&
      /(?:avif|avis|heic|heix|mif1)/i.test(buffer.toString('ascii', 8, Math.min(byteSize, 40)))
    ) {
      const ispeOffset = buffer.indexOf('ispe', 12, 'ascii');
      if (ispeOffset >= 4 && ispeOffset + 16 <= byteSize) {
        const boxSize = buffer.readUInt32BE(ispeOffset - 4);
        if (boxSize >= 20) {
          const candidateW = buffer.readUInt32BE(ispeOffset + 8);
          const candidateH = buffer.readUInt32BE(ispeOffset + 12);
          if (candidateW > 0 && candidateW <= 32768 && candidateH > 0 && candidateH <= 32768) {
            width = candidateW;
            height = candidateH;
          }
        }
      }
    }
  } catch {
    // Keep null dimensions if header is malformed
  }

  const pixels = width && height && width > 0 && height > 0 ? width * height : null;
  const bytesPerPixel = pixels ? Number((byteSize / pixels).toFixed(4)) : null;

  return {
    width,
    height,
    byteSize,
    bytesPerPixel,
    mimeType,
  };
}

/**
 * Evaluates image resolution, compression, optical blur/glare metrics, and extracted
 * OCR/Vision text density to produce explicit quality status and actionable hints.
 */
export function evaluateImageQuality(params: {
  telemetry: ImageTelemetry;
  opticalMetrics?: OpticalQualityInput | null;
  rawText?: string | null;
  detectedFieldsCount: number;
  confidence?: number | null;
  fallbackReason?: string | null;
}): {
  qualityStatus: ScanQualityStatus;
  qualityHints: string[];
} {
  const { telemetry, opticalMetrics, rawText, detectedFieldsCount, confidence } = params;
  const hints: string[] = [];

  const hasDims =
    typeof telemetry.width === 'number' &&
    typeof telemetry.height === 'number' &&
    telemetry.width > 0 &&
    telemetry.height > 0;

  const isLowDimensions =
    hasDims && (telemetry.width! < 480 || telemetry.height! < 320);
  const isTinyPayload = telemetry.byteSize < 12_000;
  const isAvifFormat = /image\/avif/i.test(telemetry.mimeType);
  const isLossyFormat = /image\/(?:jpe?g|webp|avif)/i.test(telemetry.mimeType);
  const minBpp = isAvifFormat ? 0.008 : 0.025;
  const isOverCompressed =
    isLossyFormat &&
    hasDims &&
    telemetry.width! * telemetry.height! > 20_000 &&
    telemetry.bytesPerPixel !== null &&
    telemetry.bytesPerPixel < minBpp;

  const isLowRes = isLowDimensions || isTinyPayload || isOverCompressed;

  const glareHigh =
    typeof opticalMetrics?.glarePercent === 'number' && opticalMetrics.glarePercent > 20;
  const sharpnessLow =
    typeof opticalMetrics?.sharpnessScore === 'number' && opticalMetrics.sharpnessScore < 35;
  const contrastLow =
    typeof opticalMetrics?.contrastStdDev === 'number' && opticalMetrics.contrastStdDev < 18;
  const motionBlur = Boolean(opticalMetrics?.motionBlurRisk);
  const lowVisionConf =
    typeof confidence === 'number' && confidence > 0 && confidence < 55 && detectedFieldsCount < 4;

  const hasBlurOrGlare = glareHigh || sharpnessLow || motionBlur || contrastLow || lowVisionConf;

  const cleanTextLen = (rawText || '').replace(/\s+/g, ' ').trim().length;
  const isLowText = cleanTextLen < 30 || detectedFieldsCount <= 1;

  if (isLowDimensions) {
    hints.push(
      `Captured image resolution (${telemetry.width}×${telemetry.height}) is below 480×320. Hold camera closer or switch to >= 720p capture.`
    );
  } else if (isTinyPayload || isOverCompressed) {
    hints.push(
      'Image payload is heavily compressed or small (< 12 KB), which blurs small 1.5–2 mm declarations on glossy wrappers.'
    );
  }

  if (glareHigh) {
    hints.push(
      `Specular glare detected (${opticalMetrics?.glarePercent?.toFixed(1)}% overexposed pixels). Tilt the glossy/foil pack slightly away from overhead LEDs.`
    );
  }
  if (sharpnessLow || motionBlur) {
    hints.push(
      'Frame sharpness is low or motion-blurred. Hold the package steady inside the ROI guide box or capture a still snapshot.'
    );
  }
  if (contrastLow) {
    hints.push(
      'Low label contrast detected on packaging panel. Improve diffused ambient lighting and avoid shadows across curved folds.'
    );
  }
  if (isLowText) {
    hints.push(
      'Insufficient declaration text extracted. Crop tightly to the back-of-pack Legal Metrology block (MRP, Net Wt, Mfg Date, Consumer Care).'
    );
  }

  let qualityStatus: ScanQualityStatus = 'ok';
  if (hasBlurOrGlare) {
    qualityStatus = 'blur-or-glare';
  } else if (isLowRes) {
    qualityStatus = 'low-res';
  } else if (isLowText) {
    qualityStatus = 'low-text';
  }

  if (qualityStatus === 'ok' && hints.length === 0 && detectedFieldsCount < 6) {
    hints.push(
      'Some mandatory Rule 6 declarations were not detected on this side of the pack. Rotate or flatten curved wrapper edges if fields appear on another panel.'
    );
  }

  return {
    qualityStatus,
    qualityHints: hints,
  };
}

/**
 * Vercel serverless functions enforce a 4.5 MB HTTP request body limit.
 * Capping base64 data URLs at ~2.4M chars (~1.8 MB raw binary) leaves generous
 * headroom for JSON metadata and prevents HTTP 413 Payload Too Large HTML errors.
 */
export const DEFAULT_VERCEL_DATA_URL_CHAR_CAP = 2_400_000;

export function compressCanvasToPayloadCap(
  canvas: HTMLCanvasElement,
  maxDataUrlChars = DEFAULT_VERCEL_DATA_URL_CHAR_CAP
): string {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return '';
  const qualities = [0.88, 0.76, 0.62, 0.48];
  for (const q of qualities) {
    try {
      const candidate = canvas.toDataURL('image/jpeg', q);
      if (candidate.startsWith('data:image') && candidate.length <= maxDataUrlChars) {
        return candidate;
      }
    } catch {
      return '';
    }
  }

  // Fallback: step-down spatial resolution when dense texture still exceeds cap
  if (typeof document !== 'undefined') {
    for (const scale of [0.75, 0.55, 0.4]) {
      const temp = document.createElement('canvas');
      temp.width = Math.max(16, Math.round(canvas.width * scale));
      temp.height = Math.max(16, Math.round(canvas.height * scale));
      const tCtx = temp.getContext('2d');
      if (!tCtx) break;
      tCtx.imageSmoothingEnabled = true;
      tCtx.drawImage(canvas, 0, 0, temp.width, temp.height);
      try {
        const candidate = temp.toDataURL('image/jpeg', 0.6);
        if (candidate.startsWith('data:image') && candidate.length <= maxDataUrlChars) {
          return candidate;
        }
      } catch {
        break;
      }
    }
  }

  try {
    const fallback = canvas.toDataURL('image/jpeg', 0.45);
    return fallback.startsWith('data:image') ? fallback : '';
  } catch {
    return '';
  }
}

export function compressImageElementToPayloadCap(
  img: CanvasImageSource,
  naturalWidth: number,
  naturalHeight: number,
  fallbackDataUrl: string,
  options?: {
    maxSide?: number;
    preferPngIfUnderCap?: boolean;
    maxDataUrlChars?: number;
  }
): string {
  const maxDataUrlChars = options?.maxDataUrlChars ?? DEFAULT_VERCEL_DATA_URL_CHAR_CAP;
  const maxSide = options?.maxSide ?? 1600;
  if (typeof document === 'undefined' || naturalWidth <= 0 || naturalHeight <= 0) {
    return fallbackDataUrl;
  }
  const scale = Math.min(1, maxSide / Math.max(naturalWidth, naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(16, Math.round(naturalWidth * scale));
  canvas.height = Math.max(16, Math.round(naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataUrl;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  if (options?.preferPngIfUnderCap) {
    try {
      const pngUrl = canvas.toDataURL('image/png');
      if (pngUrl.startsWith('data:image') && pngUrl.length <= maxDataUrlChars) {
        return pngUrl;
      }
    } catch {
      // Fall through to JPEG compression
    }
  }

  const compressed = compressCanvasToPayloadCap(canvas, maxDataUrlChars);
  return compressed || fallbackDataUrl;
}


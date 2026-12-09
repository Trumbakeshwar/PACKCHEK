import jsQR from 'jsqr';
import { BrowserMultiFormatReader, BrowserQRCodeSvgWriter } from '@zxing/browser';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  InvertedLuminanceSource,
  MultiFormatReader,
  RGBLuminanceSource,
  ResultPoint,
} from '@zxing/library';
import type { NormalizedBox, Point2D, QrExtractedMetadata } from '../types/conveyor';

export interface DecodedSymbologyResult {
  rawText: string;
  formatName: string;
  boundingBox?: NormalizedBox;
  corners?: Point2D[];
  payloadMetadata?: QrExtractedMetadata;
  contrastPass?: 'NATIVE_DETECTOR' | 'JSQR_RAW' | 'JSQR_CLAHE' | 'ZXING_CLAHE' | 'ROI_CROP';
}

function formatZxingFormatName(format: BarcodeFormat): string {
  switch (format) {
    case BarcodeFormat.EAN_13:
      return 'EAN-13';
    case BarcodeFormat.EAN_8:
      return 'EAN-8';
    case BarcodeFormat.UPC_A:
      return 'UPC-A';
    case BarcodeFormat.UPC_E:
      return 'UPC-E';
    case BarcodeFormat.QR_CODE:
      return 'QR_CODE';
    case BarcodeFormat.DATA_MATRIX:
      return 'DATA_MATRIX';
    case BarcodeFormat.CODE_128:
      return 'CODE-128';
    case BarcodeFormat.ITF:
      return 'ITF-14';
    default:
      return BarcodeFormat[format] || 'BARCODE';
  }
}

/**
 * Classifies and extracts structured metadata from raw QR / barcode payloads
 * (GS1 Digital Link, JSON batch/MRP metadata, GS1 AI strings, URLs, or GTINs).
 */
export function classifyQrPayload(rawInput: string): QrExtractedMetadata {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { payloadType: 'PLAIN_TEXT' };
  }

  // 1. JSON structured QR payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed);
      const rawGtin = String(obj.gtin || obj.ean || obj.barcode || obj.sku || '').replace(/\D/g, '');
      const gtin = rawGtin.length === 14 && rawGtin.startsWith('0') ? rawGtin.slice(1) : rawGtin;
      return {
        payloadType: 'QR_JSON_METADATA',
        gtin: gtin || undefined,
        batch: obj.batch || obj.lot || obj.batchNumber || undefined,
        mrp: obj.mrp !== undefined ? String(obj.mrp) : undefined,
        mfgDate: obj.mfg || obj.mfgDate || obj.pkd || undefined,
        expDate: obj.exp || obj.expDate || obj.bestBefore || undefined,
        resolvedSummary: `Structured JSON metadata (${Object.keys(obj).slice(0, 4).join(', ')})`,
      };
    } catch {
      // fall through
    }
  }

  // 2. GS1 Digital Link URL (e.g. https://id.gs1.org/01/08901030845124/10/BG-26-104)
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('/01/')) {
    const isDigitalLink = trimmed.includes('/01/');
    let urlValid = false;
    try {
      const u = new URL(trimmed);
      urlValid = u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      urlValid = false;
    }

    if (isDigitalLink) {
      const gtinMatch = trimmed.match(/\/01\/(\d{8,14})/);
      const batchMatch = trimmed.match(/\/10\/([^/?#]+)/);
      const expMatch = trimmed.match(/\/17\/(\d{6})/);
      const mfgMatch = trimmed.match(/\/11\/(\d{6})/);
      const mrpQueryMatch = trimmed.match(/[?&](?:392\d|mrp)=([0-9.]+)/i);
      let gtin = gtinMatch ? gtinMatch[1] : '';
      if (gtin.length === 14 && gtin.startsWith('0')) gtin = gtin.slice(1);
      return {
        payloadType: 'GS1_DIGITAL_LINK',
        gtin: gtin || undefined,
        batch: batchMatch ? decodeURIComponent(batchMatch[1]) : undefined,
        mrp: mrpQueryMatch ? mrpQueryMatch[1] : undefined,
        mfgDate: mfgMatch ? mfgMatch[1] : undefined,
        expDate: expMatch ? expMatch[1] : undefined,
        urlValid,
        resolvedSummary: `GS1 Digital Link${gtin ? ` · GTIN ${gtin}` : ''}${
          batchMatch ? ` · Batch ${decodeURIComponent(batchMatch[1])}` : ''
        }`,
      };
    }

    return {
      payloadType: 'HTTPS_URL',
      urlValid,
      resolvedSummary: urlValid ? 'Valid web URL payload' : 'Malformed URL payload',
    };
  }

  // 3. GS1 Application Identifier string: (01)...(10)...(3922)...
  if (trimmed.includes('(01)')) {
    const gtinMatch = trimmed.match(/\(01\)(\d{8,14})/);
    const batchMatch = trimmed.match(/\(10\)([^(]+)/);
    const expMatch = trimmed.match(/\(17\)(\d{6})/);
    const mfgMatch = trimmed.match(/\(11\)(\d{6})/);
    const mrpMatch = trimmed.match(/\(392\d\)([0-9.]+)/);
    let gtin = gtinMatch ? gtinMatch[1] : '';
    if (gtin.length === 14 && gtin.startsWith('0')) gtin = gtin.slice(1);
    return {
      payloadType: 'GS1_AI_STRING',
      gtin: gtin || undefined,
      batch: batchMatch ? batchMatch[1].trim() : undefined,
      mrp: mrpMatch ? mrpMatch[1] : undefined,
      mfgDate: mfgMatch ? mfgMatch[1] : undefined,
      expDate: expMatch ? expMatch[1] : undefined,
      resolvedSummary: `GS1 AI Payload${gtin ? ` · GTIN ${gtin}` : ''}`,
    };
  }

  // 4. Plain numeric GTIN / EAN / UPC
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (/^\d{8,14}$/.test(trimmed) || (digitsOnly.length >= 8 && digitsOnly.length === trimmed.length)) {
    const gtin = digitsOnly.length === 14 && digitsOnly.startsWith('0') ? digitsOnly.slice(1) : digitsOnly;
    return {
      payloadType: 'GTIN_NUMERIC',
      gtin,
      resolvedSummary: `Numeric GTIN (${gtin.length} digits)`,
    };
  }

  return {
    payloadType: 'PLAIN_TEXT',
    resolvedSummary: 'Plain text / custom SKU code',
  };
}

/**
 * Converts RGBA pixels to 1-channel grayscale luminance (BT.601).
 */
export function rgbaToGrayscale(rgba: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const len = width * height;
  const gray = new Uint8ClampedArray(len);
  for (let i = 0, p = 0; i < len; i++, p += 4) {
    gray[i] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
  }
  return gray;
}

/**
 * Applies fast tiled Contrast Limited Adaptive Histogram Equalization (CLAHE)
 * on a grayscale frame to rescue QR/barcodes under harsh glare, shadows, or low contrast.
 */
export function applyTiledClaheGray(
  gray: Uint8ClampedArray,
  width: number,
  height: number,
  gridX = 4,
  gridY = 4,
  clipLimit = 3.2
): Uint8ClampedArray {
  if (width < 16 || height < 16) return gray;
  const out = new Uint8ClampedArray(gray.length);
  const tilesX = Math.max(1, gridX);
  const tilesY = Math.max(1, gridY);
  const tileW = width / tilesX;
  const tileH = height / tilesY;

  // Precompute clipped CDF LUT per tile
  const luts: Uint8Array[][] = [];
  for (let ty = 0; ty < tilesY; ty++) {
    luts[ty] = [];
    const y0 = Math.floor(ty * tileH);
    const y1 = ty === tilesY - 1 ? height : Math.floor((ty + 1) * tileH);
    for (let tx = 0; tx < tilesX; tx++) {
      const x0 = Math.floor(tx * tileW);
      const x1 = tx === tilesX - 1 ? width : Math.floor((tx + 1) * tileW);
      const hist = new Uint32Array(256);
      let count = 0;
      for (let y = y0; y < y1; y++) {
        const row = y * width;
        for (let x = x0; x < x1; x++) {
          hist[gray[row + x]]++;
          count++;
        }
      }

      if (count === 0) {
        const identity = new Uint8Array(256);
        for (let i = 0; i < 256; i++) identity[i] = i;
        luts[ty][tx] = identity;
        continue;
      }

      const clipThreshold = Math.max(1, Math.floor((clipLimit * count) / 256));
      let excess = 0;
      for (let i = 0; i < 256; i++) {
        if (hist[i] > clipThreshold) {
          excess += hist[i] - clipThreshold;
          hist[i] = clipThreshold;
        }
      }
      const redist = Math.floor(excess / 256);
      for (let i = 0; i < 256; i++) {
        hist[i] += redist;
      }

      const lut = new Uint8Array(256);
      let cdf = 0;
      const denom = Math.max(1, count);
      for (let i = 0; i < 256; i++) {
        cdf += hist[i];
        lut[i] = Math.min(255, Math.round((cdf * 255) / denom));
      }
      luts[ty][tx] = lut;
    }
  }

  // Bilinear tile interpolation for smooth seam-free local contrast
  for (let y = 0; y < height; y++) {
    const gy = (y + 0.5) / tileH - 0.5;
    const ty0 = Math.max(0, Math.min(tilesY - 1, Math.floor(gy)));
    const ty1 = Math.max(0, Math.min(tilesY - 1, ty0 + 1));
    const fy = Math.max(0, Math.min(1, gy - ty0));
    const row = y * width;

    for (let x = 0; x < width; x++) {
      const gx = (x + 0.5) / tileW - 0.5;
      const tx0 = Math.max(0, Math.min(tilesX - 1, Math.floor(gx)));
      const tx1 = Math.max(0, Math.min(tilesX - 1, tx0 + 1));
      const fx = Math.max(0, Math.min(1, gx - tx0));

      const v = gray[row + x];
      const top = luts[ty0][tx0][v] * (1 - fx) + luts[ty0][tx1][v] * fx;
      const bot = luts[ty1][tx0][v] * (1 - fx) + luts[ty1][tx1][v] * fx;
      out[row + x] = Math.round(top * (1 - fy) + bot * fy);
    }
  }

  return out;
}

function grayToRgba(gray: Uint8ClampedArray): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(gray.length * 4);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const v = gray[i];
    rgba[p] = v;
    rgba[p + 1] = v;
    rgba[p + 2] = v;
    rgba[p + 3] = 255;
  }
  return rgba;
}

function buildNormalizedBoxFromPoints(
  pts: Array<{ x: number; y: number }>,
  width: number,
  height: number
): { boundingBox?: NormalizedBox; corners?: Point2D[] } {
  if (!pts || pts.length === 0 || !width || !height) return {};
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const corners: Point2D[] = [];
  for (const pt of pts) {
    const nx = Math.max(0, Math.min(1, pt.x / width));
    const ny = Math.max(0, Math.min(1, pt.y / height));
    corners.push({ x: nx, y: ny });
    if (nx < minX) minX = nx;
    if (ny < minY) minY = ny;
    if (nx > maxX) maxX = nx;
    if (ny > maxY) maxY = ny;
  }
  const pad = 0.012;
  const x = Math.max(0, minX - pad);
  const y = Math.max(0, minY - pad);
  const bw = Math.min(1 - x, Math.max(0.04, maxX - minX + pad * 2));
  const bh = Math.min(1 - y, Math.max(0.04, maxY - minY + pad * 2));
  return {
    boundingBox: { x, y, width: bw, height: bh },
    corners,
  };
}

function createWorkerSafeMultiFormatReader(): MultiFormatReader {
  const hints = new Map<DecodeHintType, any>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.QR_CODE,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.ITF,
  ]);
  const reader = new MultiFormatReader();
  reader.setHints(hints);
  return reader;
}

let sharedZxingReader: MultiFormatReader | null = null;
function getSharedZxingReader(): MultiFormatReader {
  if (!sharedZxingReader) {
    sharedZxingReader = createWorkerSafeMultiFormatReader();
  }
  return sharedZxingReader;
}

function tryZxingDecodeGray(
  gray: Uint8ClampedArray,
  width: number,
  height: number,
  invert = false
): DecodedSymbologyResult | null {
  try {
    const reader = getSharedZxingReader();
    const baseSource = new RGBLuminanceSource(gray, width, height);
    const source = invert ? new InvertedLuminanceSource(baseSource) : baseSource;
    const bitmap = new BinaryBitmap(new HybridBinarizer(source));
    const res = reader.decodeWithState(bitmap);
    const rawText = res.getText();
    const pts: ResultPoint[] = res.getResultPoints() || [];
    const { boundingBox, corners } = buildNormalizedBoxFromPoints(
      pts.map((p) => ({ x: p.getX(), y: p.getY() })),
      width,
      height
    );
    return {
      rawText,
      formatName: formatZxingFormatName(res.getBarcodeFormat()),
      boundingBox,
      corners,
      payloadMetadata: classifyQrPayload(rawText),
      contrastPass: 'ZXING_CLAHE',
    };
  } catch {
    return null;
  }
}

function cropRgbaRegion(
  rgba: Uint8ClampedArray,
  srcW: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rw * rh * 4);
  for (let y = 0; y < rh; y++) {
    const srcStart = ((ry + y) * srcW + rx) * 4;
    const dstStart = y * rw * 4;
    out.set(rgba.subarray(srcStart, srcStart + rw * 4), dstStart);
  }
  return out;
}

function remapBoxToFullFrame(
  box: NormalizedBox | undefined,
  corners: Point2D[] | undefined,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  fullW: number,
  fullH: number
): { boundingBox?: NormalizedBox; corners?: Point2D[] } {
  const mappedBox = box
    ? {
        x: (rx + box.x * rw) / fullW,
        y: (ry + box.y * rh) / fullH,
        width: (box.width * rw) / fullW,
        height: (box.height * rh) / fullH,
      }
    : undefined;
  const mappedCorners = corners
    ? corners.map((c) => ({
        x: (rx + c.x * rw) / fullW,
        y: (ry + c.y * rh) / fullH,
      }))
    : undefined;
  return { boundingBox: mappedBox, corners: mappedCorners };
}

/**
 * Pure byte-buffer multi-pass QR & 1D Barcode decoder (Web Worker safe — zero DOM usage).
 * Pipeline:
 * 1) jsQR on raw RGBA (fast + exact 4-corner quad)
 * 2) Grayscale + tiled CLAHE contrast enhancement -> jsQR (glare / low contrast)
 * 3) @zxing/library MultiFormatReader on CLAHE grayscale + inverted pass (1D barcodes + dense QRs)
 * 4) Center ROI crop pass for distant / small packaging labels
 */
export function decodeBarcodeOrQrFromImageData(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): DecodedSymbologyResult | null {
  if (!rgba || rgba.length < width * height * 4 || width <= 0 || height <= 0) {
    return null;
  }

  // Pass 1: jsQR direct pass with built-in inversion support
  const rawQr = jsQR(rgba, width, height, { inversionAttempts: 'attemptBoth' });
  if (rawQr && rawQr.data) {
    const pts = [
      rawQr.location.topLeftCorner,
      rawQr.location.topRightCorner,
      rawQr.location.bottomRightCorner,
      rawQr.location.bottomLeftCorner,
    ];
    const { boundingBox, corners } = buildNormalizedBoxFromPoints(pts, width, height);
    return {
      rawText: rawQr.data,
      formatName: 'QR_CODE',
      boundingBox,
      corners,
      payloadMetadata: classifyQrPayload(rawQr.data),
      contrastPass: 'JSQR_RAW',
    };
  }

  // Pass 2: Grayscale + CLAHE contrast enhancement -> jsQR
  const gray = rgbaToGrayscale(rgba, width, height);
  const claheGray = applyTiledClaheGray(gray, width, height, 4, 4, 3.2);
  const claheRgba = grayToRgba(claheGray);

  const claheQr = jsQR(claheRgba, width, height, { inversionAttempts: 'attemptBoth' });
  if (claheQr && claheQr.data) {
    const pts = [
      claheQr.location.topLeftCorner,
      claheQr.location.topRightCorner,
      claheQr.location.bottomRightCorner,
      claheQr.location.bottomLeftCorner,
    ];
    const { boundingBox, corners } = buildNormalizedBoxFromPoints(pts, width, height);
    return {
      rawText: claheQr.data,
      formatName: 'QR_CODE',
      boundingBox,
      corners,
      payloadMetadata: classifyQrPayload(claheQr.data),
      contrastPass: 'JSQR_CLAHE',
    };
  }

  // Pass 3: @zxing/library MultiFormatReader on CLAHE grayscale (1D + 2D + inverted)
  const zxingClahe =
    tryZxingDecodeGray(claheGray, width, height, false) ||
    tryZxingDecodeGray(gray, width, height, false) ||
    tryZxingDecodeGray(claheGray, width, height, true);
  if (zxingClahe) return zxingClahe;

  // Pass 4: Center ROI crop (middle 65% x 75%) for distant or cluttered conveyor frames
  if (width >= 160 && height >= 120) {
    const rw = Math.round(width * 0.65);
    const rh = Math.round(height * 0.75);
    const rx = Math.round((width - rw) / 2);
    const ry = Math.round((height - rh) / 2);
    const roiRgba = cropRgbaRegion(claheRgba, width, rx, ry, rw, rh);
    const roiQr = jsQR(roiRgba, rw, rh, { inversionAttempts: 'attemptBoth' });
    if (roiQr && roiQr.data) {
      const pts = [
        roiQr.location.topLeftCorner,
        roiQr.location.topRightCorner,
        roiQr.location.bottomRightCorner,
        roiQr.location.bottomLeftCorner,
      ];
      const localGeo = buildNormalizedBoxFromPoints(pts, rw, rh);
      const mapped = remapBoxToFullFrame(
        localGeo.boundingBox,
        localGeo.corners,
        rx,
        ry,
        rw,
        rh,
        width,
        height
      );
      return {
        rawText: roiQr.data,
        formatName: 'QR_CODE',
        boundingBox: mapped.boundingBox,
        corners: mapped.corners,
        payloadMetadata: classifyQrPayload(roiQr.data),
        contrastPass: 'ROI_CROP',
      };
    }

    const roiGray = rgbaToGrayscale(roiRgba, rw, rh);
    const roiZxing = tryZxingDecodeGray(roiGray, rw, rh, false);
    if (roiZxing) {
      const mapped = remapBoxToFullFrame(
        roiZxing.boundingBox,
        roiZxing.corners,
        rx,
        ry,
        rw,
        rh,
        width,
        height
      );
      return {
        ...roiZxing,
        boundingBox: mapped.boundingBox,
        corners: mapped.corners,
        contrastPass: 'ROI_CROP',
      };
    }
  }

  return null;
}

export function createMultiFormatReader(): BrowserMultiFormatReader {
  const hints = new Map<DecodeHintType, any>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.ITF,
    BarcodeFormat.QR_CODE,
    BarcodeFormat.DATA_MATRIX,
  ]);
  return new BrowserMultiFormatReader(hints);
}

/**
 * Multi-pass 1D Barcode / 2D QR Code decoder from an HTML5 Canvas.
 * Runs native Chromium BarcodeDetector first (with bounding box extraction),
 * then delegates to the CLAHE + jsQR + ZXing dual-engine pipeline.
 */
export async function decodeBarcodeOrQrFromCanvas(
  sourceCanvas: HTMLCanvasElement
): Promise<DecodedSymbologyResult | null> {
  if (!sourceCanvas || sourceCanvas.width === 0 || sourceCanvas.height === 0) {
    return null;
  }

  const w = sourceCanvas.width;
  const h = sourceCanvas.height;

  // Pass 1: Native BarcodeDetector API (when available in Chromium browsers)
  const NativeDetector = typeof window !== 'undefined' ? (window as any).BarcodeDetector : undefined;
  if (typeof NativeDetector === 'function') {
    try {
      const detector = new NativeDetector({
        formats: [
          'qr_code',
          'data_matrix',
          'ean_13',
          'ean_8',
          'upc_a',
          'upc_e',
          'code_128',
          'itf',
        ],
      });
      const detected = await detector.detect(sourceCanvas);
      if (Array.isArray(detected) && detected.length > 0 && detected[0]?.rawValue) {
        const hit = detected[0];
        const rawText = String(hit.rawValue);
        let boundingBox: NormalizedBox | undefined;
        let corners: Point2D[] | undefined;
        if (Array.isArray(hit.cornerPoints) && hit.cornerPoints.length >= 3) {
          const geo = buildNormalizedBoxFromPoints(hit.cornerPoints, w, h);
          boundingBox = geo.boundingBox;
          corners = geo.corners;
        } else if (hit.boundingBox) {
          boundingBox = {
            x: Math.max(0, hit.boundingBox.x / w),
            y: Math.max(0, hit.boundingBox.y / h),
            width: Math.min(1, hit.boundingBox.width / w),
            height: Math.min(1, hit.boundingBox.height / h),
          };
        }
        return {
          rawText,
          formatName: String(hit.format || 'BARCODE').toUpperCase().replace(/-/g, '_'),
          boundingBox,
          corners,
          payloadMetadata: classifyQrPayload(rawText),
          contrastPass: 'NATIVE_DETECTOR',
        };
      }
    } catch {
      // Fall through cleanly to CLAHE + jsQR + ZXing
    }
  }

  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const imgData = ctx.getImageData(0, 0, w, h);
  return decodeBarcodeOrQrFromImageData(imgData.data, w, h);
}

/**
 * Decode a 1D Barcode or 2D QR Code from an image URL or Data URL.
 */
export async function decodeBarcodeOrQrFromImageUrl(
  imageUrl: string
): Promise<DecodedSymbologyResult | null> {
  if (!imageUrl) return null;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    if (!imageUrl.startsWith('data:') && !imageUrl.startsWith('blob:')) {
      el.crossOrigin = 'anonymous';
    }
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load image for barcode/QR decoding.'));
    el.src = imageUrl;
  });

  const canvas = document.createElement('canvas');
  const maxDim = 1200;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  canvas.width = Math.max(1, Math.round((img.naturalWidth || 640) * scale));
  canvas.height = Math.max(1, Math.round((img.naturalHeight || 480) * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  return decodeBarcodeOrQrFromCanvas(canvas);
}

export async function decodeBarcodeOrQrFromFile(
  file: File
): Promise<DecodedSymbologyResult | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await decodeBarcodeOrQrFromImageUrl(objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Generates an SVG Data URL QR Code for any GS1 Digital Link or GTIN string.
 */
export function createQrSvgDataUrl(payload: string, size = 132): string {
  try {
    const writer = new BrowserQRCodeSvgWriter();
    const svgEl = writer.write(payload, size, size);
    svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const serialized = new XMLSerializer().serializeToString(svgEl);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
  } catch {
    return '';
  }
}

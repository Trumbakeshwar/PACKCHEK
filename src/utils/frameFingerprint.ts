/**
 * Lightweight perceptual frame fingerprinting & change-detection utilities.
 * Uses a 9x8 difference hash (64-bit structural gradient signature) plus
 * a 4x4 quantized luminance signature (16 nibbles) so both edge-pattern swaps
 * and brightness/color shifts between consecutive products are reliably detected.
 */

export function computeFrameFingerprint(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): string {
  if (!rgba || rgba.length === 0 || width <= 0 || height <= 0) {
    return '00000000000000000000000000000000';
  }

  // Sample 9x8 grid inside the frame for horizontal gradient dHash (64 bits = 16 hex chars)
  const dGridW = 9;
  const dGridH = 8;
  const dLuma = new Float32Array(dGridW * dGridH);

  for (let gy = 0; gy < dGridH; gy++) {
    const sy = Math.min(height - 1, Math.floor(((gy + 0.5) / dGridH) * height));
    for (let gx = 0; gx < dGridW; gx++) {
      const sx = Math.min(width - 1, Math.floor(((gx + 0.5) / dGridW) * width));
      const idx = (sy * width + sx) * 4;
      dLuma[gy * dGridW + gx] =
        0.299 * (rgba[idx] ?? 0) + 0.587 * (rgba[idx + 1] ?? 0) + 0.114 * (rgba[idx + 2] ?? 0);
    }
  }

  let dHashHex = '';
  for (let gy = 0; gy < dGridH; gy++) {
    let byteVal = 0;
    for (let gx = 0; gx < 8; gx++) {
      const left = dLuma[gy * dGridW + gx];
      const right = dLuma[gy * dGridW + gx + 1];
      if (left > right) {
        byteVal |= 1 << (7 - gx);
      }
    }
    dHashHex += byteVal.toString(16).padStart(2, '0');
  }

  // Sample 4x4 coarse color/luma blocks (16 nibbles = 16 hex chars)
  let lumaNibbles = '';
  for (let by = 0; by < 4; by++) {
    const sy = Math.min(height - 1, Math.floor(((by + 0.5) / 4) * height));
    for (let bx = 0; bx < 4; bx++) {
      const sx = Math.min(width - 1, Math.floor(((bx + 0.5) / 4) * width));
      const idx = (sy * width + sx) * 4;
      const yVal =
        0.299 * (rgba[idx] ?? 0) + 0.587 * (rgba[idx + 1] ?? 0) + 0.114 * (rgba[idx + 2] ?? 0);
      const bucket = Math.max(0, Math.min(15, Math.floor(yVal / 16)));
      lumaNibbles += bucket.toString(16);
    }
  }

  return `${dHashHex}${lumaNibbles}`;
}

export function computeCanvasFrameFingerprint(canvas: HTMLCanvasElement): string | null {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (!imgData?.data || imgData.data.length === 0) return null;
    return computeFrameFingerprint(imgData.data, canvas.width, canvas.height);
  } catch {
    return null;
  }
}

export function computeFingerprintDistance(
  fpA: string | null | undefined,
  fpB: string | null | undefined
): number {
  if (!fpA || !fpB) return 1;
  if (fpA === fpB) return 0;
  if (fpA.length !== 32 || fpB.length !== 32) {
    return fpA === fpB ? 0 : 1;
  }

  // First 16 hex chars = 64-bit dHash Hamming distance
  let bitDiffs = 0;
  for (let i = 0; i < 16; i += 2) {
    const aByte = parseInt(fpA.slice(i, i + 2), 16);
    const bByte = parseInt(fpB.slice(i, i + 2), 16);
    if (Number.isNaN(aByte) || Number.isNaN(bByte)) return 1;
    let xor = aByte ^ bByte;
    while (xor > 0) {
      bitDiffs += xor & 1;
      xor >>= 1;
    }
  }
  const dHashDistance = bitDiffs / 64;

  // Last 16 hex chars = 16 quantized luminance buckets (0..15)
  let lumaDiffSum = 0;
  for (let i = 16; i < 32; i++) {
    const aVal = parseInt(fpA[i], 16);
    const bVal = parseInt(fpB[i], 16);
    if (Number.isNaN(aVal) || Number.isNaN(bVal)) return 1;
    lumaDiffSum += Math.abs(aVal - bVal) / 15;
  }
  const lumaDistance = lumaDiffSum / 16;

  return Math.min(1, Math.max(dHashDistance, lumaDistance * 1.15));
}

export function hasFrameChangedSignificantly(
  prevFp: string | null | undefined,
  nextFp: string | null | undefined,
  threshold = 0.14
): boolean {
  if (!prevFp || !nextFp) return true;
  return computeFingerprintDistance(prevFp, nextFp) >= threshold;
}

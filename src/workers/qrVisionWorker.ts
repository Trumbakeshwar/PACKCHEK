import { decodeBarcodeOrQrFromImageData, rgbaToGrayscale } from '../utils/barcodeScanner';
import { computeFrameFingerprint } from '../utils/frameFingerprint';
import type { RoiStabilityState } from '../types/conveyor';

export interface VisionWorkerRequest {
  frameId: number;
  width: number;
  height: number;
  buffer: ArrayBuffer;
}

export interface VisionWorkerResponse {
  frameId: number;
  decoded: ReturnType<typeof decodeBarcodeOrQrFromImageData>;
  roiState: RoiStabilityState;
  motionDelta: number;
  roiEdgeEnergy: number;
  sceneJustStabilized: boolean;
  frameFingerprint: string;
  processingMs: number;
}

const GRID_W = 32;
const GRID_H = 24;

let prevRoiGrid: Float32Array | null = null;
let stableConsecutiveCount = 0;
let lastReportedState: RoiStabilityState = 'EMPTY';
let hasEmittedStableForCurrentScene = false;

/**
 * Computes central ROI motion delta & edge energy on a downsampled 32x24 grid
 * to detect when a physical package enters and stabilizes inside the alignment ROI.
 */
function analyzeRoiStability(
  gray: Uint8ClampedArray,
  width: number,
  height: number
): {
  roiState: RoiStabilityState;
  motionDelta: number;
  roiEdgeEnergy: number;
  sceneJustStabilized: boolean;
} {
  const x0 = Math.floor(width * 0.16);
  const x1 = Math.floor(width * 0.84);
  const y0 = Math.floor(height * 0.12);
  const y1 = Math.floor(height * 0.88);
  const roiW = Math.max(1, x1 - x0);
  const roiH = Math.max(1, y1 - y0);

  const curGrid = new Float32Array(GRID_W * GRID_H);
  for (let gy = 0; gy < GRID_H; gy++) {
    const sy = y0 + Math.floor(((gy + 0.5) / GRID_H) * roiH);
    const rowOffset = sy * width;
    for (let gx = 0; gx < GRID_W; gx++) {
      const sx = x0 + Math.floor(((gx + 0.5) / GRID_W) * roiW);
      curGrid[gy * GRID_W + gx] = gray[rowOffset + sx];
    }
  }

  let edgeSum = 0;
  let edgeCount = 0;
  for (let gy = 0; gy < GRID_H - 1; gy++) {
    for (let gx = 0; gx < GRID_W - 1; gx++) {
      const c = curGrid[gy * GRID_W + gx];
      const r = curGrid[gy * GRID_W + gx + 1];
      const d = curGrid[(gy + 1) * GRID_W + gx];
      edgeSum += Math.abs(c - r) + Math.abs(c - d);
      edgeCount++;
    }
  }
  const roiEdgeEnergy = edgeCount > 0 ? edgeSum / edgeCount : 0;

  let motionDelta = 0;
  if (prevRoiGrid && prevRoiGrid.length === curGrid.length) {
    let diffSum = 0;
    for (let i = 0; i < curGrid.length; i++) {
      diffSum += Math.abs(curGrid[i] - prevRoiGrid[i]);
    }
    motionDelta = diffSum / curGrid.length;
  }
  prevRoiGrid = curGrid;

  let roiState: RoiStabilityState = 'EMPTY';
  let sceneJustStabilized = false;

  if (roiEdgeEnergy < 5.5) {
    roiState = 'EMPTY';
    stableConsecutiveCount = 0;
    hasEmittedStableForCurrentScene = false;
  } else if (motionDelta > 7.5) {
    roiState = 'MOVING';
    stableConsecutiveCount = 0;
    hasEmittedStableForCurrentScene = false;
  } else {
    stableConsecutiveCount++;
    if (stableConsecutiveCount >= 2) {
      roiState = 'STABLE';
      if (!hasEmittedStableForCurrentScene && lastReportedState !== 'EMPTY') {
        sceneJustStabilized = true;
        hasEmittedStableForCurrentScene = true;
      } else if (!hasEmittedStableForCurrentScene && stableConsecutiveCount === 2) {
        sceneJustStabilized = true;
        hasEmittedStableForCurrentScene = true;
      }
    } else {
      roiState = 'MOVING';
    }
  }

  lastReportedState = roiState;
  return {
    roiState,
    motionDelta: Number(motionDelta.toFixed(1)),
    roiEdgeEnergy: Number(roiEdgeEnergy.toFixed(1)),
    sceneJustStabilized,
  };
}

self.onmessage = (event: MessageEvent<VisionWorkerRequest>) => {
  const start = performance.now();
  const { frameId, width, height, buffer } = event.data;
  const rgba = new Uint8ClampedArray(buffer);

  const gray = rgbaToGrayscale(rgba, width, height);
  const roi = analyzeRoiStability(gray, width, height);
  const decoded = decodeBarcodeOrQrFromImageData(rgba, width, height);
  const frameFingerprint = computeFrameFingerprint(rgba, width, height);

  const response: VisionWorkerResponse = {
    frameId,
    decoded,
    roiState: roi.roiState,
    motionDelta: roi.motionDelta,
    roiEdgeEnergy: roi.roiEdgeEnergy,
    sceneJustStabilized: roi.sceneJustStabilized,
    frameFingerprint,
    processingMs: Math.round(performance.now() - start),
  };

  self.postMessage(response);
};

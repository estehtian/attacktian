/**
 * FrameCapture - helpers for grabbing a downscaled frame from the live renderer.
 *
 * WebGPU canvases do not support `preserveDrawingBuffer`, so a capture must read the canvas in the
 * same task that rendered it. `BaseGameLoop.captureFrameAsync` queues a request and the loop fulfils
 * it right after the next render; the pure helpers here keep sizing and blank-frame detection testable.
 *
 * @public @derived reachable
 */

export type FrameCaptureMimeType = 'image/webp' | 'image/jpeg' | 'image/png';

/** @public @derived reachable */
export interface FrameCaptureOptions {
  /** Longest allowed output width in pixels. Defaults to 640. The frame is never upscaled. */
  maxWidth?: number;
  /** Output encoding. Defaults to `image/webp`. */
  type?: FrameCaptureMimeType;
  /** Lossy quality from 0 to 1. Defaults to 0.8. */
  quality?: number;
  /** Gives up and resolves `null` if no frame is rendered in time. Defaults to 4000. */
  timeoutMs?: number;
}

/** @public @derived reachable */
export interface FrameLumaStats {
  /** Mean luma, 0-255. */
  meanLuma: number;
  /** Standard deviation of luma, 0-255. */
  lumaStdDev: number;
  /** Number of the 16 luma buckets that hold at least 0.5% of pixels. */
  distinctBuckets: number;
}

/** @public @derived reachable */
export interface FrameCaptureResult {
  width: number;
  height: number;
  mimeType: FrameCaptureMimeType;
  /** Encoded image as base64, without a data-URL prefix. */
  base64: string;
  luma: FrameLumaStats;
  /** True when the frame is black, a single flat colour, or otherwise carries no picture. */
  blank: boolean;
}

/** @internal @derived */
export const DEFAULT_FRAME_CAPTURE_MAX_WIDTH = 640;
/** @internal @derived */
export const DEFAULT_FRAME_CAPTURE_TIMEOUT_MS = 4000;

const BLANK_MEAN_LUMA = 2;
const BLANK_STD_DEV = 2.5;
const BLANK_MAX_BUCKETS = 4;
const BUCKET_PRESENCE_RATIO = 0.005;

/**
 * Fits a source size inside `maxWidth`, keeping aspect ratio and never upscaling.
 *
 * @internal @derived
 */
export function fitCaptureSize(sourceWidth: number, sourceHeight: number, maxWidth: number = DEFAULT_FRAME_CAPTURE_MAX_WIDTH): { width: number; height: number } {
  if (!(sourceWidth > 0) || !(sourceHeight > 0)) {
    return { width: 0, height: 0 };
  }
  const limit = Math.max(1, Math.floor(maxWidth));
  const scale = Math.min(1, limit / sourceWidth);
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}

/**
 * Computes luma statistics over RGBA pixel data (Rec. 601 weights).
 *
 * @internal @derived
 */
export function analyseFrameLuma(rgba: ArrayLike<number>): FrameLumaStats {
  const pixelCount = Math.floor(rgba.length / 4);
  if (pixelCount === 0) {
    return { meanLuma: 0, lumaStdDev: 0, distinctBuckets: 0 };
  }
  const buckets = new Array<number>(16).fill(0);
  let sum = 0;
  let sumSquares = 0;
  for (let index = 0; index < pixelCount; index++) {
    const offset = index * 4;
    const luma = 0.299 * rgba[offset]! + 0.587 * rgba[offset + 1]! + 0.114 * rgba[offset + 2]!;
    sum += luma;
    sumSquares += luma * luma;
    const bucket = Math.min(15, Math.floor(luma / 16));
    buckets[bucket] = (buckets[bucket] ?? 0) + 1;
  }
  const mean = sum / pixelCount;
  const variance = Math.max(0, sumSquares / pixelCount - mean * mean);
  const minimum = pixelCount * BUCKET_PRESENCE_RATIO;
  return {
    meanLuma: mean,
    lumaStdDev: Math.sqrt(variance),
    distinctBuckets: buckets.filter(count => count >= minimum).length,
  };
}

/**
 * A frame is blank when it is near-black, or flat enough that it cannot show a scene.
 *
 * @internal @derived
 */
export function isBlankFrame(stats: FrameLumaStats): boolean {
  if (stats.meanLuma < BLANK_MEAN_LUMA) {
    return true;
  }
  return stats.lumaStdDev < BLANK_STD_DEV && stats.distinctBuckets <= BLANK_MAX_BUCKETS;
}

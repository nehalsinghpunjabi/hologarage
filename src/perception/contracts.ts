import { LANDMARK_COUNT, TRACKING_CONFIG } from '../config/tracking.config';
import type { Handedness } from '../types/tracking';
import type { Milliseconds } from '../types/units';

export const HAND_COUNT = TRACKING_CONFIG.maxHands;
export const LANDMARK_COMPONENTS = LANDMARK_COUNT * 3;

/** One inference result. Arrays are owned by the source until the callback returns. */
export interface TrackingSample {
  readonly timestamp: Milliseconds;
  readonly inferenceMs: Milliseconds;
  readonly handCount: number;
  readonly landmarks: Float32Array;
  readonly worldLandmarks: Float32Array;
  readonly handedness: readonly Handedness[];
  readonly confidence: readonly number[];
}

/**
 * Configuration handed to the tracking worker in its `init` message.
 *
 * It lives here rather than in `tracking.worker.ts` because that file must emit **no** ES module
 * syntax — a single `export` would make it a module and break the classic worker it has to be
 * (see that file's header). A type-only import is erased, so declaring it here keeps both sides
 * checked against one shape while the worker stays import-free.
 */
export interface WorkerInitConfig {
  readonly landmarkCount: number;
  readonly maxHands: number;
}

export interface HandTrackingSource {
  readonly kind: 'worker' | 'main';
  init(): Promise<void>;
  bind(stream: MediaStream): Promise<void>;
  onSample(callback: (sample: TrackingSample) => void): () => void;
  suspend(): void;
  resume(): void;
  dispose(): void;
}

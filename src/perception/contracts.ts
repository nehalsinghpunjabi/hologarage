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

export interface HandTrackingSource {
  readonly kind: 'worker' | 'main';
  init(): Promise<void>;
  bind(stream: MediaStream): Promise<void>;
  onSample(callback: (sample: TrackingSample) => void): () => void;
  suspend(): void;
  resume(): void;
  dispose(): void;
}

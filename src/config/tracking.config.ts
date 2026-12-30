import type { Hertz, Milliseconds } from '../types/units';

/**
 * Hand-tracking configuration (spec §10.2, ARCHITECTURE.md §7).
 */

/** MediaPipe hand topology: 21 landmarks per hand, groups ordered base → tip. */
export const LANDMARK_COUNT = 21;

/**
 * Named landmark indices. Using names rather than magic integers is the difference between a
 * recognizer that reads like its definition and one that has to be decoded.
 */
export const Landmark = {
  Wrist: 0,
  ThumbCmc: 1,
  ThumbMcp: 2,
  ThumbIp: 3,
  ThumbTip: 4,
  IndexMcp: 5,
  IndexPip: 6,
  IndexDip: 7,
  IndexTip: 8,
  MiddleMcp: 9,
  MiddlePip: 10,
  MiddleDip: 11,
  MiddleTip: 12,
  RingMcp: 13,
  RingPip: 14,
  RingDip: 15,
  RingTip: 16,
  PinkyMcp: 17,
  PinkyPip: 18,
  PinkyDip: 19,
  PinkyTip: 20,
} as const;

export const CAMERA_CONFIG = {
  /** Preferred stream. Degrades to the fallback if the device cannot satisfy it. */
  preferred: { width: 1280, height: 720, frameRate: 30 },
  fallback: { width: 640, height: 480, frameRate: 30 },
  facingMode: 'user',
} as const;

export const TRACKING_CONFIG = {
  /** Inference rate. Decoupled from the render loop (FR-TRK-2, NFR-PRF-1). */
  inferenceHz: 30 as Hertz,
  maxHands: 2,

  /**
   * How long the worker may take to start. It covers downloading the runtime and model, about 9 MB
   * on a first visit, so it has to suit a slow connection. Real failures report themselves at once.
   */
  workerStartupMs: 60_000 as Milliseconds,

  /** MediaPipe detection and tracking confidences. */
  minHandDetectionConfidence: 0.5,
  minHandPresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,

  /**
   * How long a hand stays present without a fresh sample. Several inference intervals, so a dropped
   * sample or two is bridged; short, so a hand that has gone does not keep gesturing.
   */
  handExpiryMs: 200 as Milliseconds,

  /**
   * Tracking-loss grace window (FR-TRK-4). Loss is a pause, not a reset: state is retained and
   * the hologram eases to a neutral hover rather than vanishing.
   */
  lossGraceMs: 500 as Milliseconds,
} as const;

/**
 * One Euro filter parameters (FR-REC-8). The filter is not currently wired in.
 *
 * A fixed low-pass forces a choice between jitter at rest and lag in motion. The One Euro
 * filter adapts its cutoff to speed and avoids the trade-off: `minCutoff` governs smoothing
 * when the hand is still, `beta` how aggressively the cutoff opens up as it moves.
 */
export const ONE_EURO_CONFIG = {
  minCutoff: 1.0,
  beta: 0.007,
  derivativeCutoff: 1.0,
} as const;

/** Confidence band boundaries. FR-TRK-5 forbids showing a raw number to the user. */
export const CONFIDENCE_BANDS = {
  low: 0.4,
  good: 0.65,
  strong: 0.85,
} as const;

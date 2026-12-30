import type { MutableQuat, MutableVec3, Vec3Like } from './math';
import type { Metres, Milliseconds, Normalized } from './units';

/**
 * Hand-tracking contracts (ARCHITECTURE.md §7).
 *
 * `HandFrame` is the boundary between `perception/` and everything downstream. It is a
 * pre-allocated struct mutated in place for the process lifetime — one instance per hand — so
 * nothing here may become an allocation site (NFR-PRF-2, B-14).
 */

export type Handedness = 'left' | 'right';

/** Coarse tracking status surfaced to the HUD. FR-TRK-5 forbids showing a raw confidence number. */
export type TrackingStatus = 'initializing' | 'ready' | 'tracking' | 'lost' | 'unavailable';

/** Confidence expressed in bands, which is what the user can actually act on. */
export type ConfidenceBand = 'none' | 'low' | 'good' | 'strong';

/**
 * How a consumer reconciles 30 Hz samples with 60 Hz rendering (ADR-5).
 *
 * `interpolate` renders roughly one sample period in the past and is perfectly smooth — used by
 * the hologram anchor, where 33 ms of latency on a floating object is imperceptible.
 * `extrapolate` predicts forward with no added latency but can overshoot on direction changes —
 * used by the pointer ray, where the user is in a closed correction loop and feels latency
 * immediately.
 */
export type TemporalPolicy = 'interpolate' | 'extrapolate';

/**
 * An orthonormal frame derived from the palm (FR-SPC-7, ARCHITECTURE.md §6.3).
 *
 * The hologram anchors to this rather than to a screen point, which is why it stays above the
 * palm as the wrist rolls.
 */
export interface PalmFrame {
  /** Palm centroid in world space. */
  readonly origin: MutableVec3;
  /** Palm normal, sign-corrected by handedness so it always points away from the back of the hand. */
  readonly normal: MutableVec3;
  /** Basis vector along the palm, wrist → middle finger. */
  readonly forward: MutableVec3;
  /** Basis vector across the palm, completing the right-handed frame. */
  readonly right: MutableVec3;
  /** The frame's rotation, for slerping between samples rather than interpolating Euler angles. */
  readonly rotation: MutableQuat;
}

/**
 * One hand at one render timestamp: smoothed, temporally reconstructed, metric.
 *
 * Landmarks are struct-of-arrays `Float32Array`s rather than arrays of objects, so a hand's
 * worth of data is two contiguous allocations made once, not 21 objects made per sample.
 */
export interface HandFrame {
  /** As labelled when the hand appeared. Not a stable identity: two hands can carry the same label. */
  handedness: Handedness;
  /** False when this hand is not currently tracked; consumers must check before reading. */
  present: boolean;
  /** Detection confidence in [0, 1]; decays to zero across the tracking-loss grace window. */
  confidence: Normalized;
  /** Timestamp of the sample this frame was reconstructed for. */
  timestamp: Milliseconds;
  /** Age of the newest underlying sample. The honest measure of perceived input latency. */
  sampleAge: Milliseconds;

  /** Normalized image-space landmarks, `LANDMARK_COUNT * 3` components. Screen-anchored stability. */
  readonly landmarks: Float32Array;
  /** World landmarks in metres, origin at the hand's geometric centre. Metric truth (FR-SPC-1). */
  readonly worldLandmarks: Float32Array;

  /** Index MCP to pinky MCP distance in metres — the project's scale reference (FR-SPC-4). */
  palmSpan: Metres;
  readonly palm: PalmFrame;
}

/** Read-only view handed to recognizers, which must not mutate their input (FR-REC-3). */
export type ReadonlyHandFrame = Readonly<Omit<HandFrame, 'palm'>> & {
  readonly palm: {
    readonly origin: Vec3Like;
    readonly normal: Vec3Like;
    readonly forward: Vec3Like;
    readonly right: Vec3Like;
  };
};

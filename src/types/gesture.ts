import type { Milliseconds, Normalized } from './units';

/**
 * Gesture contracts (ARCHITECTURE.md §8).
 *
 * Recognizers are pure functions of a hand frame that write into a caller-supplied score
 * (FR-REC-3). They hold no state, know nothing of time, and know nothing of the vehicle — which
 * is what makes them testable against recorded fixtures with no camera and no GPU.
 */

/** The launch vocabulary (FR-GST-1..9). Extended by registration, never by editing consumers. */
export type GestureId =
  'openPalm' | 'pinch' | 'fist' | 'peace' | 'threeFingers' | 'thumbsUp' | 'point' | 'wristRoll';

/**
 * Discrete gestures are edge-triggered — they fire once on entry. Continuous gestures are
 * level-driven — they publish a value every frame while held (FR-REC-7).
 */
export type GestureKind = 'discrete' | 'continuous';

/** A recognizer's output for one hand on one frame. Pre-allocated and reused. */
export interface GestureScore {
  /** Confidence in [0, 1]. Never a bare boolean (FR-REC-2). */
  confidence: Normalized;
  /**
   * For continuous gestures, the recognized magnitude — pinch strength, wrist roll delta. Zero
   * for discrete gestures.
   */
  magnitude: number;
}

/** Per-gesture tuning. Every value is configuration, never a literal in recognizer code. */
export interface GestureParams {
  /** Minimum confidence to be considered at all. */
  readonly detectionThreshold: Normalized;
  /** Lower threshold to *stop* an active gesture. The gap is what prevents boundary flicker. */
  readonly releaseThreshold: Normalized;
  /** Sustained time above threshold before a discrete gesture fires. */
  readonly holdMs: Milliseconds;
  /** Minimum interval before the same discrete gesture may fire again. */
  readonly cooldownMs: Milliseconds;
}

/** Live gesture state for one hand. Hot: read by the intent resolver, never by React. */
export interface GestureState {
  /** The single arbitration winner, or null (FR-REC-6). */
  active: GestureId | null;
  activeConfidence: Normalized;
  /** Continuous magnitude of the active gesture, if any. */
  activeMagnitude: number;
  /** The most recent discrete gesture to fire, with its timestamp. */
  lastDiscrete: GestureId | null;
  lastDiscreteAt: Milliseconds;
}

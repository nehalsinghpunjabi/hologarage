import type { GestureId, GestureParams } from '../types/gesture';

/**
 * Gesture tuning (spec §10.2).
 *
 * Every value here is data, not a literal in recognizer code, so tuning in Milestone 7 is an
 * exercise in editing this file rather than hunting through eight recognizers.
 *
 * The defaults favour precision over recall (FR-REC-1): a missed gesture costs a retry, whereas
 * a false positive makes the whole interface feel possessed.
 */

const DEFAULT_PARAMS: GestureParams = {
  detectionThreshold: 0.7,
  releaseThreshold: 0.55,
  holdMs: 200,
  cooldownMs: 600,
};

export const GESTURE_PARAMS: Readonly<Record<GestureId, GestureParams>> = {
  /* Spawning is a deliberate, one-off act; a longer hold makes accidental triggering unlikely. */
  openPalm: { ...DEFAULT_PARAMS, holdMs: 350, cooldownMs: 1500 },

  /* Pinch is continuous and drives direct manipulation, so it must engage immediately —
     a hold window here would feel like the grab was ignored. */
  pinch: { ...DEFAULT_PARAMS, detectionThreshold: 0.6, releaseThreshold: 0.4, holdMs: 0 },

  fist: DEFAULT_PARAMS,
  peace: DEFAULT_PARAMS,
  threeFingers: DEFAULT_PARAMS,

  /* Engine start is irreversible within a session, so it is held to a higher bar. */
  thumbsUp: { ...DEFAULT_PARAMS, detectionThreshold: 0.75, holdMs: 300, cooldownMs: 1500 },

  /* Pointing is used constantly for selection; a hold window would make it feel sluggish. */
  point: { ...DEFAULT_PARAMS, holdMs: 80, cooldownMs: 0 },

  /* Wrist roll is level-driven and continuous, so hold and cooldown do not apply. */
  wristRoll: { ...DEFAULT_PARAMS, detectionThreshold: 0.5, holdMs: 0, cooldownMs: 0 },
};

/**
 * Geometric thresholds, all expressed in **palm spans** rather than pixels or metres.
 *
 * This is what makes recognition scale-invariant (FR-REC-5): a pinch is "thumb-to-index below
 * 0.35 palm spans", so it behaves identically whether the user's hand is near the camera or
 * far from it, large or small.
 */
export const GESTURE_GEOMETRY = {
  /** Thumb-tip to index-tip distance at which pinch strength reaches 1.0. */
  pinchClosed: 0.35,
  /** Distance at which pinch strength falls to 0. */
  pinchOpen: 0.95,

  /** A fingertip further than this from its MCP joint counts as extended. */
  fingerExtended: 1.15,
  /** Closer than this counts as curled. */
  fingerCurled: 0.75,

  /** Minimum mean spread between adjacent fingertips for an open palm. */
  openPalmSpread: 0.55,
  /** Minimum separation between index and middle tips for a peace sign. */
  peaceSeparation: 0.45,

  /** Palm normal must face the camera within this dot product for open palm to score. */
  palmFacingDot: 0.55,

  /** Thumb direction must oppose image-space gravity by at least this much for thumbs up. */
  thumbsUpVertical: 0.6,

  /** Wrist roll below this delta per frame is treated as noise. */
  wristRollDeadzone: 0.015,
} as const;

/** Interaction timings that belong to gestures rather than to any one recognizer. */
export const GESTURE_TIMING = {
  /** Sustained hover before a hover becomes a selection (FR-SEL-5/7). */
  selectDwellMs: 260,
  /** Sustained pointing at nothing before the selection clears (FR-SEL-7). */
  clearDwellMs: 900,
  /** Hand movement below this fraction of a palm span is treated as held still. */
  grabDeadzone: 0.06,
} as const;

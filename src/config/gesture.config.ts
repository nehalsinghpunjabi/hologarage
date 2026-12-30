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
  /* Spawning is a deliberate, one-off act; the hold is what makes accidental triggering unlikely,
     and it does that job better than a high confidence bar. Holding a pose for a quarter second
     is a clear statement of intent, whereas demanding 0.7 confidence from a seven-way conjunction
     just rejected real open hands. The threshold is eased and the hold does the discriminating. */
  openPalm: {
    ...DEFAULT_PARAMS,
    detectionThreshold: 0.55,
    releaseThreshold: 0.4,
    holdMs: 260,
    cooldownMs: 1500,
  },

  /* Slightly easier per hand than one palm, because it needs both at once, and held longer. */
  twoPalms: {
    ...DEFAULT_PARAMS,
    detectionThreshold: 0.45,
    releaseThreshold: 0.3,
    holdMs: 350,
  },

  /* Pinch is continuous and drives direct manipulation, so it must engage immediately —
     a hold window here would feel like the grab was ignored. */
  pinch: { ...DEFAULT_PARAMS, detectionThreshold: 0.55, releaseThreshold: 0.3, holdMs: 0 },

  /* Puts the car away, so it has to be meant. Hands pass through a fist on the way to other poses, a
     thumbs-up above all, but not for half a second. */
  fist: {
    ...DEFAULT_PARAMS,
    detectionThreshold: 0.6,
    releaseThreshold: 0.45,
    holdMs: 500,
    cooldownMs: 1500,
  },
  peace: DEFAULT_PARAMS,
  threeFingers: DEFAULT_PARAMS,

  /* A generous threshold plus a hold: the hold is the right instrument for "did they mean it". What
     keeps it apart from `fist` is where the thumb is, not how high this bar sits. */
  thumbsUp: {
    ...DEFAULT_PARAMS,
    detectionThreshold: 0.6,
    releaseThreshold: 0.45,
    holdMs: 320,
    cooldownMs: 1500,
  },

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
  /**
   * How much depth counts toward that distance. MediaPipe guesses depth from one picture and is
   * centimetres out on fingertips, enough on its own to turn a closed pinch into an open one.
   */
  pinchDepthWeight: 0.4,
  /** Distance at which pinch strength falls to 0. */
  pinchOpen: 0.85,

  /**
   * How far the index tip must be from its own knuckle, in palm spans, for a pinch to count.
   *
   * Proximity alone is not a pinch: on a fist or a thumbs-up the folded index tip sits right by the
   * thumb. Folded, it is 0.25–0.55 spans from its knuckle. Pinching it is further, but often not by
   * much, because people pinch with a bent finger; the previous bar of about 0.7 turned those away.
   */
  pinchIndexFolded: 0.5,
  pinchIndexOut: 0.64,

  /** A fingertip further than this from its MCP joint counts as extended. */
  fingerExtended: 1.15,
  /** Closer than this counts as curled. Real folded fingers measure 0.25–0.55 spans. */
  fingerCurled: 0.55,

  /**
   * The thumb needs its own thresholds: it is shorter than the fingers and its MCP-to-tip
   * distance spans a different range, so reusing `fingerExtended` would report every thumb as
   * curled and make thumbs-up unreachable.
   */
  thumbExtended: 0.95,
  thumbCurled: 0.55,

  /** Thumb tip to index knuckle: at or below `thumbTucked` it is a fist, at `thumbClear` it is up. */
  thumbTucked: 0.5,
  thumbClear: 0.75,

  /** Palm width as a fraction of palm length, for when the palm turns and its width collapses. */
  palmLengthToSpan: 0.72,

  /** Mean spread between adjacent fingertips at which an open palm scores its full bonus. */
  openPalmSpread: 0.55,

  /**
   * The one hard floor on an open palm: how extended the *least* extended finger must be.
   *
   * This is what separates an open hand from a fist, a point or a pinch, now that openness is a
   * mean rather than a conjunction. Set generously — it must reject a curled finger without
   * punishing a relaxed one.
   */
  openPalmMinFinger: 0.4,

  /**
   * How much a fully closed hand-shape costs an otherwise-open palm, as a fraction.
   *
   * Spread is a shading term, not a gate: fingers held together is still an open hand, so at
   * worst it removes a quarter of the confidence rather than vetoing the gesture.
   */
  openPalmSpreadWeight: 0.25,
  /** Minimum separation between index and middle tips for a peace sign. */
  peaceSeparation: 0.45,

  /** Thumb direction must oppose image-space gravity by at least this much for thumbs up. */
  thumbsUpVertical: 0.6,

  /** Wrist roll below this delta per frame is treated as noise. */
  wristRollDeadzone: 0.015,

  /**
   * Roll is measured from the palm's `right` axis projected into the image plane. Edge-on to the
   * camera that projection collapses and the angle becomes noise, so roll is only reported as
   * confident above this projected length.
   */
  wristRollReliability: 0.35,
} as const;

/**
 * Direct manipulation while pinching (FR-GST-10/12).
 *
 * The grab is deliberately the whole manipulation model: no selection state, no per-part modes.
 * Pinch takes hold of the vehicle, hand movement carries it and wrist roll turns it.
 */
export const GRAB_CONFIG = {
  /** Pinch confidence that takes hold. */
  engage: 0.55,
  /** Confidence that lets go. The gap is what stops a grab flickering at the boundary. */
  release: 0.25,
  /**
   * How long the pinch must look open, or the hand be missing, before the car is dropped. Tracking
   * loses fast-moving fingers for a few frames at a time, and moving fast is when dropping it is worst.
   */
  letGoMs: 180,
  lostHandMs: 500,

  /** Car movement per hand movement. Above 1 so the whole view is reachable without stretching. */
  moveGain: 1.5,
  /** How closely the car keeps up with the hand: higher is tighter. */
  grabLambda: 18,

  /** Radians of vehicle yaw per radian of wrist roll. A wrist manages about a third of a turn. */
  rotationGain: 2.4,
  /** Yaw damping. Lower is heavier; this is what keeps landmark jitter out of the rotation. */
  rotationLambda: 12,
  /**
   * Roll ignored after taking hold. An arm moving sideways tilts the hand a little; without this,
   * every move also turned the car.
   */
  rotationSlack: 0.16,
  /** Roll per frame beyond which the sample is discarded as a tracking glitch. */
  maxRollDelta: 1.0,

  /** The car grows by this much while held, so it is plain that the pinch took. */
  heldScale: 1.06,
  heldScaleLambda: 14,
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

/**
 * The gestures this build actually evaluates.
 *
 * Everything not listed stays implemented, tested and registered — it is simply never scored, so
 * it cannot win arbitration, cannot suppress a gesture that matters, and costs nothing per frame.
 * Narrowing the vocabulary here is the single largest reliability lever available, and it is a
 * data change rather than a code deletion precisely so the full set can come back by editing one
 * line.
 *
 * `wristRoll` is a **channel**, not a competitor: it never wins arbitration. `point` is excluded even
 * though it works, because a hand on its way into a pinch passes through a pose that `point` also claims.
 * `twoPalms` is not listed because no single hand can make it; `GestureSystem` handles it.
 */
export const ACTIVE_GESTURES: readonly GestureId[] = [
  'openPalm',
  'thumbsUp',
  'pinch',
  'fist',
  'wristRoll',
];

/** Deterministic tie-break order. Earlier wins equal confidence; this is policy, never mount order. */
export const GESTURE_PRIORITY: readonly GestureId[] = [
  'fist',
  'thumbsUp',
  'peace',
  'threeFingers',
  'twoPalms',
  'openPalm',
  'pinch',
  'point',
  'wristRoll',
];
export const GESTURE_SMOOTHING = { confidenceAlpha: 0.35 } as const;

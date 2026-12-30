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

  /* Pinch is continuous and drives direct manipulation, so it must engage immediately —
     a hold window here would feel like the grab was ignored. */
  pinch: { ...DEFAULT_PARAMS, detectionThreshold: 0.6, releaseThreshold: 0.4, holdMs: 0 },

  fist: DEFAULT_PARAMS,
  peace: DEFAULT_PARAMS,
  threeFingers: DEFAULT_PARAMS,

  /* The 0.75 bar existed because `fist` is one folded thumb away from a thumbs-up and firing the
     wrong one closed the doors. `fist` is no longer in `ACTIVE_GESTURES`, so that confusion pair
     cannot occur and the bar was buying nothing but rejections. Confirmation moves to the hold
     window, which is the right instrument for "did they mean it" — a generous threshold plus
     temporal confirmation, exactly as a deliberate one-off action wants. */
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
  /** Distance at which pinch strength falls to 0. */
  pinchOpen: 0.95,

  /**
   * Minimum index extension for a pinch to count.
   *
   * Proximity alone is not a pinch. On a thumbs-up the curled index fingertip sits close to the
   * extended thumb tip, scoring a full-strength pinch — and because pinch is level-driven, it
   * suppressed the discrete thumbs-up entirely. A real pinch has the index out and curved toward
   * the thumb.
   */
  pinchIndexExtension: 0.35,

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
  /** Pinch confidence that takes hold. Above `pinch`'s own detection bar, so a grab is decisive. */
  engage: 0.62,
  /** Confidence that lets go. The gap is what stops a grab flickering at the boundary. */
  release: 0.38,

  /**
   * Follow stiffness while free, and while held.
   *
   * Free, the vehicle trails the hand loosely — it is *accompanying* the user, not welded to
   * them, which is what keeps an imprecise palm pose from feeling like a tracking failure. Held,
   * it tightens so the object goes where it is put and the grab reads as direct contact.
   */
  followLambda: 6,
  grabLambda: 16,

  /** Radians of vehicle yaw per radian of wrist roll. */
  rotationGain: 1.6,
  /** Yaw damping. Lower is heavier; this is what keeps landmark jitter out of the rotation. */
  rotationLambda: 12,
  /**
   * Wrist-roll delta per frame beyond which the sample is discarded as a tracking glitch. Any
   * genuine wrist motion is far below this.
   */
  maxRollDelta: 1.0,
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
 * Why these four:
 *
 * - `openPalm`, `thumbsUp`, `pinch` are the demo's entire interaction model.
 * - `wristRoll` is a **channel**, not a competitor: it never wins arbitration, and the grab needs
 *   it to rotate the vehicle.
 *
 * `point` is deliberately excluded even though it works. It is continuous, like `pinch`, and both
 * score on an extended index finger — a hand mid-way into a pinch passes through a pose that
 * `point` also claims. Selection is not part of this interaction model, so keeping `point` active
 * would risk the one gesture the demo depends on to buy a feature nothing uses. `fist`, `peace`
 * and `threeFingers` drive door behaviour the supplied asset cannot perform at all.
 */
export const ACTIVE_GESTURES: readonly GestureId[] = ['openPalm', 'thumbsUp', 'pinch', 'wristRoll'];

/** Deterministic tie-break order. Earlier wins equal confidence; this is policy, never mount order. */
export const GESTURE_PRIORITY: readonly GestureId[] = [
  'fist',
  'thumbsUp',
  'peace',
  'threeFingers',
  'openPalm',
  'pinch',
  'point',
  'wristRoll',
];
export const GESTURE_SMOOTHING = { confidenceAlpha: 0.35 } as const;

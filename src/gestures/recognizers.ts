import { GESTURE_GEOMETRY } from '../config/gesture.config';
import { Landmark } from '../config/tracking.config';
import type { GestureScore } from '../types/gesture';
import type { ReadonlyHandFrame } from '../types/tracking';

/**
 * The recognizer vocabulary (FR-GST-1..9, FR-REC-3/5/9).
 *
 * Every function here is **pure**: a function of one hand frame that writes into a
 * caller-supplied score and holds no state. That is what makes them testable against recorded
 * fixtures with no camera, no GPU and no scene, and it is why all temporal logic — hold windows,
 * hysteresis, cooldowns — lives in the evaluator instead (ADR-6).
 *
 * ## Scale invariance (FR-REC-5)
 *
 * Every distance is measured on **world landmarks** (metres) and divided by palm span, so a
 * threshold means the same thing whether the user's hand is near the camera or far from it.
 * Nothing here may mix normalized image coordinates with metric distances: they are different
 * units, and dividing one by the other yields an uncalibrated number that only appears to work.
 *
 * Image-space landmarks are used in exactly one place — thumb verticality — because "up" is a
 * property of the camera frame, not of the hand. That computation normalizes by its own vector
 * length, so it stays unitless.
 *
 * ## Confusion pairs (FR-REC-9)
 *
 * `fist`/`thumbsUp` and `peace`/`threeFingers` differ by a single digit. Each pair is mutually
 * exclusive **by construction** rather than left to arbitration: every recognizer takes the
 * `min` of its required terms, and each pair disagrees on at least one term. `fist` requires a
 * folded thumb where `thumbsUp` requires an extended one; `peace` requires a curled ring finger
 * where `threeFingers` requires an extended one.
 */

/* Scratch — module scope so the hot path allocates nothing (NFR-PRF-2, B-14). */
const pointA = { x: 0, y: 0, z: 0 };
const pointB = { x: 0, y: 0, z: 0 };

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function write(out: GestureScore, confidence: number, magnitude = 0): void {
  out.confidence = clamp01(confidence);
  out.magnitude = magnitude;
}

function read(
  target: { x: number; y: number; z: number },
  hand: ReadonlyHandFrame,
  index: number,
): void {
  const base = index * 3;
  const p = hand.worldLandmarks;
  target.x = p[base] ?? 0;
  target.y = p[base + 1] ?? 0;
  target.z = p[base + 2] ?? 0;
}

/** Distance between two world landmarks, expressed in palm spans. */
function span(hand: ReadonlyHandFrame, from: number, to: number): number {
  read(pointA, hand, from);
  read(pointB, hand, to);
  return (
    Math.hypot(pointA.x - pointB.x, pointA.y - pointB.y, pointA.z - pointB.z) /
    Math.max(hand.palmSpan, 1e-4)
  );
}

/**
 * Maps a raw measurement onto [0,1] between two configured thresholds.
 *
 * This is what turns a distance into a *confidence*. Returning an unbounded ratio instead — as
 * the first implementation did — makes scores comparable only by accident, so a "0.9" carries no
 * consistent meaning across recognizers and arbitration between them is arbitrary.
 */
function ramp(value: number, low: number, high: number): number {
  return clamp01((value - low) / (high - low));
}

/** How extended a finger is: 0 fully curled, 1 fully extended. */
function extension(hand: ReadonlyHandFrame, mcp: number, tip: number): number {
  return ramp(span(hand, mcp, tip), GESTURE_GEOMETRY.fingerCurled, GESTURE_GEOMETRY.fingerExtended);
}

function curl(hand: ReadonlyHandFrame, mcp: number, tip: number): number {
  return 1 - extension(hand, mcp, tip);
}

/** The thumb has its own thresholds; it is shorter than the fingers. */
function thumbExtension(hand: ReadonlyHandFrame): number {
  return ramp(
    span(hand, Landmark.ThumbMcp, Landmark.ThumbTip),
    GESTURE_GEOMETRY.thumbCurled,
    GESTURE_GEOMETRY.thumbExtended,
  );
}

/**
 * How curled the *least* curled finger is — thumb excluded.
 *
 * `min`, not a mean. A mean lets one strongly extended finger be outvoted by the other three:
 * a pointing hand has three fingers curled and averages 0.75, which cleared the fist threshold
 * and made `point` and `fist` fire together. "Every finger is curled" is a conjunction, and
 * every other recognizer here expresses its conjunction the same way.
 */
function fingersCurled(hand: ReadonlyHandFrame): number {
  return Math.min(
    curl(hand, Landmark.IndexMcp, Landmark.IndexTip),
    curl(hand, Landmark.MiddleMcp, Landmark.MiddleTip),
    curl(hand, Landmark.RingMcp, Landmark.RingTip),
    curl(hand, Landmark.PinkyMcp, Landmark.PinkyTip),
  );
}

export function openPalm(hand: ReadonlyHandFrame, out: GestureScore): void {
  const fingers = Math.min(
    extension(hand, Landmark.IndexMcp, Landmark.IndexTip),
    extension(hand, Landmark.MiddleMcp, Landmark.MiddleTip),
    extension(hand, Landmark.RingMcp, Landmark.RingTip),
    extension(hand, Landmark.PinkyMcp, Landmark.PinkyTip),
    thumbExtension(hand),
  );

  /* Spread separates a flat open palm from four fingers held together. */
  const spread =
    (span(hand, Landmark.IndexTip, Landmark.MiddleTip) +
      span(hand, Landmark.MiddleTip, Landmark.RingTip) +
      span(hand, Landmark.RingTip, Landmark.PinkyTip)) /
    3;
  const spreadScore = ramp(
    spread,
    GESTURE_GEOMETRY.openPalmSpread * 0.5,
    GESTURE_GEOMETRY.openPalmSpread,
  );

  /* The palm must be flat-on to the camera rather than edge-on. The absolute value accepts the
     back of the hand as well as the palm: with five fingers extended and spread that is still a
     deliberate open-hand gesture. A signed test would be tighter, but the sign convention of
     MediaPipe's world-landmark z axis cannot be confirmed without hardware, and guessing it
     would make the gesture silently fail on real input. Flagged for hardware tuning. */
  const facing = ramp(
    Math.abs(hand.palm.normal.z),
    GESTURE_GEOMETRY.palmFacingDot * 0.5,
    GESTURE_GEOMETRY.palmFacingDot,
  );

  write(out, Math.min(fingers, spreadScore, facing));
}

export function pinch(hand: ReadonlyHandFrame, out: GestureScore): void {
  const distance = span(hand, Landmark.ThumbTip, Landmark.IndexTip);
  /* Inverted ramp: closer means stronger. */
  const proximity = 1 - ramp(distance, GESTURE_GEOMETRY.pinchClosed, GESTURE_GEOMETRY.pinchOpen);

  /* Proximity alone is not a pinch. On a thumbs-up the curled index tip sits close to the
     extended thumb tip, which scored full strength and — being level-driven — suppressed the
     discrete thumbs-up. Requiring the index to be out distinguishes a pinch from a thumb
     resting against a closed hand. */
  const indexOut = ramp(
    extension(hand, Landmark.IndexMcp, Landmark.IndexTip),
    0,
    GESTURE_GEOMETRY.pinchIndexExtension,
  );

  const strength = Math.min(proximity, indexOut);
  write(out, strength, strength);
}

/**
 * A closed fist requires the thumb folded as well as the fingers.
 *
 * The thumb term is what makes `fist` and `thumbsUp` mutually exclusive. Without it, `fist`
 * scored at least as high as `thumbsUp` on **every** possible input — because `thumbsUp` was
 * defined as `min(verticality, fistScore)` — so a thumbs-up was recognized as a fist and fired
 * "close all doors" instead of "start engine".
 */
export function fist(hand: ReadonlyHandFrame, out: GestureScore): void {
  write(out, Math.min(fingersCurled(hand), 1 - thumbExtension(hand)));
}

export function peace(hand: ReadonlyHandFrame, out: GestureScore): void {
  const separation = ramp(
    span(hand, Landmark.IndexTip, Landmark.MiddleTip),
    GESTURE_GEOMETRY.peaceSeparation * 0.5,
    GESTURE_GEOMETRY.peaceSeparation,
  );
  write(
    out,
    Math.min(
      extension(hand, Landmark.IndexMcp, Landmark.IndexTip),
      extension(hand, Landmark.MiddleMcp, Landmark.MiddleTip),
      /* The discriminator against `threeFingers`, which requires this finger extended. */
      curl(hand, Landmark.RingMcp, Landmark.RingTip),
      curl(hand, Landmark.PinkyMcp, Landmark.PinkyTip),
      separation,
    ),
  );
}

export function threeFingers(hand: ReadonlyHandFrame, out: GestureScore): void {
  write(
    out,
    Math.min(
      extension(hand, Landmark.IndexMcp, Landmark.IndexTip),
      extension(hand, Landmark.MiddleMcp, Landmark.MiddleTip),
      /* The discriminator against `peace`, which requires this finger curled. */
      extension(hand, Landmark.RingMcp, Landmark.RingTip),
      curl(hand, Landmark.PinkyMcp, Landmark.PinkyTip),
    ),
  );
}

export function thumbsUp(hand: ReadonlyHandFrame, out: GestureScore): void {
  /* Verticality is the one measurement taken in image space: "up" belongs to the camera frame,
     not to the hand. Normalizing by the vector's own length keeps it unitless — dividing an
     image-space delta by a metric palm span, as the first version did, mixes units. */
  const p = hand.landmarks;
  const mcp = Landmark.ThumbMcp * 3;
  const tip = Landmark.ThumbTip * 3;
  const dx = (p[tip] ?? 0) - (p[mcp] ?? 0);
  /* Image y grows downward, so an upward thumb gives a positive value here. */
  const dy = (p[mcp + 1] ?? 0) - (p[tip + 1] ?? 0);
  const length = Math.hypot(dx, dy);
  const upwards = length > 1e-6 ? dy / length : 0;

  const vertical = ramp(
    upwards,
    GESTURE_GEOMETRY.thumbsUpVertical * 0.5,
    GESTURE_GEOMETRY.thumbsUpVertical,
  );

  write(out, Math.min(fingersCurled(hand), thumbExtension(hand), vertical));
}

export function point(hand: ReadonlyHandFrame, out: GestureScore): void {
  /* The thumb is deliberately unconstrained: people point with it tucked and with it out, and
     requiring either would reject half of all users (spec §10.3). */
  write(
    out,
    Math.min(
      extension(hand, Landmark.IndexMcp, Landmark.IndexTip),
      curl(hand, Landmark.MiddleMcp, Landmark.MiddleTip),
      curl(hand, Landmark.RingMcp, Landmark.RingTip),
      curl(hand, Landmark.PinkyMcp, Landmark.PinkyTip),
    ),
  );
}

/**
 * Wrist roll, reported as a **signed angle** in radians.
 *
 * FR-GST-4 wants a delta, but a recognizer is pure and cannot hold the previous frame. So this
 * reports the current signed roll and the consumer differences it — which is also more robust,
 * since a consumer that misses a frame still computes a correct delta.
 *
 * The first implementation returned `Math.abs(palm.right.y)`, discarding both the sign and the
 * angle: rotating the wrist left and right produced identical output, so the vehicle could only
 * ever rotate one way.
 *
 * Confidence reflects *measurability*. Edge-on to the camera the palm's right axis projects to
 * almost nothing and the angle degenerates into noise.
 */
export function wristRoll(hand: ReadonlyHandFrame, out: GestureScore): void {
  const right = hand.palm.right;
  const projected = Math.hypot(right.x, right.y);
  const roll = Math.atan2(right.y, right.x);
  const reliability = ramp(
    projected,
    GESTURE_GEOMETRY.wristRollReliability * 0.5,
    GESTURE_GEOMETRY.wristRollReliability,
  );
  write(out, reliability, roll);
}

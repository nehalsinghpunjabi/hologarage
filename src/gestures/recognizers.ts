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

function metres(hand: ReadonlyHandFrame, from: number, to: number): number {
  read(pointA, hand, from);
  read(pointB, hand, to);
  return Math.hypot(pointA.x - pointB.x, pointA.y - pointB.y, pointA.z - pointB.z);
}

/**
 * The hand's own unit of length: palm width, or palm length when width has collapsed.
 *
 * Width alone is not stable. On photographs of real hands MediaPipe's palm width shrank from
 * 0.07 m to 0.024 m as the palm turned, while wrist-to-knuckle length barely moved. Dividing by
 * the collapsed width inflated every ratio threefold, so a pinch made side-on to the camera —
 * the natural way to pinch — needed the fingertips a centimetre apart to register.
 */
function handScale(hand: ReadonlyHandFrame): number {
  const length = metres(hand, Landmark.Wrist, Landmark.MiddleMcp);
  return Math.max(hand.palmSpan, length * GESTURE_GEOMETRY.palmLengthToSpan, 1e-4);
}

/** Distance between two world landmarks, expressed in palm spans. */
function span(hand: ReadonlyHandFrame, from: number, to: number): number {
  return metres(hand, from, to) / handScale(hand);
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

/**
 * An open hand held up to the camera — the demo's spawn gesture, and the one that must not fail.
 *
 * ## Why this is a mean and not a `min`
 *
 * Every other recognizer here expresses a conjunction with `min`, and for discriminating between
 * similar poses that is right. For `openPalm` it was the defect. The previous version took the
 * `min` of five finger extensions, a spread term and a facing term: a **seven-way conjunction**
 * where any single weak term dragged the whole score to zero. One relaxed ring finger, a thumb
 * tucked slightly, a hand tilted a few degrees off axis — each independently killed the gesture,
 * which is precisely the "slightly bent fingers / imperfect extension / moderate camera angles"
 * failure this had to tolerate. Lowering the thresholds would not have fixed it; the brittleness
 * was in the aggregation, and a lower `min` is still a `min`.
 *
 * So openness is now the **mean** of the four fingers: evidence that accumulates rather than a
 * chain that breaks at its weakest link. One bent finger costs about a quarter of the score
 * instead of all of it.
 *
 * ## What still has to hold
 *
 * A mean alone would accept poses it must not — three curled fingers and one extended averages
 * respectably, and that is a `point`. So a single floor survives: **no finger may be fully
 * curled.** That is what separates an open hand from a fist, a point or a pinch, and it is a
 * genuine discriminator rather than a strictness knob.
 *
 * The **thumb is excluded entirely.** People hold an open hand with the thumb splayed, alongside
 * the palm, or half-tucked, and all three are unambiguously an open hand. It contributed nothing
 * to discrimination — no competing gesture in the active set has four extended fingers — while
 * being the most variable measurement of the five.
 *
 * Spread is demoted from a gate to a mild **bonus**: fingers held together is still an open hand,
 * so it should shade confidence rather than veto the gesture.
 */
export function openPalm(hand: ReadonlyHandFrame, out: GestureScore): void {
  const index = extension(hand, Landmark.IndexMcp, Landmark.IndexTip);
  const middle = extension(hand, Landmark.MiddleMcp, Landmark.MiddleTip);
  const ring = extension(hand, Landmark.RingMcp, Landmark.RingTip);
  const pinky = extension(hand, Landmark.PinkyMcp, Landmark.PinkyTip);

  const openness = (index + middle + ring + pinky) / 4;

  /* The one hard floor: a fully curled finger means this is some other pose. Deliberately
     generous — it rejects a curled finger, not an imperfectly straight one. */
  const weakest = Math.min(index, middle, ring, pinky);
  const noneCurled = ramp(
    weakest,
    GESTURE_GEOMETRY.openPalmMinFinger * 0.4,
    GESTURE_GEOMETRY.openPalmMinFinger,
  );

  /* Spread separates a splayed palm from fingers held together — a shading term, never a gate. */
  const spread =
    (span(hand, Landmark.IndexTip, Landmark.MiddleTip) +
      span(hand, Landmark.MiddleTip, Landmark.RingTip) +
      span(hand, Landmark.RingTip, Landmark.PinkyTip)) /
    3;
  const spreadBonus =
    1 -
    GESTURE_GEOMETRY.openPalmSpreadWeight *
      (1 - ramp(spread, GESTURE_GEOMETRY.openPalmSpread * 0.4, GESTURE_GEOMETRY.openPalmSpread));

  /* There is deliberately no "palm faces the camera" term. There used to be, and on photographs of
     hands held perfectly flat-on MediaPipe's world landmarks still gave a palm normal of ~0 — so
     the gate rejected the clearest open hands in the set. Extended fingers are the evidence. */
  write(out, Math.min(openness, noneCurled) * spreadBonus);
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

  /* Thumb *length* barely separates a thumbs-up from a fist: MediaPipe reports 0.79–1.09 spans for
     one and 0.69–0.83 for the other. How far the tip stands clear of the index knuckle does:
     0.84–1.06 against 0.36–0.50, measured on photographs (see `recordedHands.ts`). */
  const clear = ramp(
    span(hand, Landmark.ThumbTip, Landmark.IndexMcp),
    GESTURE_GEOMETRY.thumbTucked,
    GESTURE_GEOMETRY.thumbClear,
  );

  write(out, Math.min(fingersCurled(hand), clear, vertical));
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

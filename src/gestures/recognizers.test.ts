import { describe, expect, it } from 'vitest';
import { GESTURE_PARAMS } from '../config/gesture.config';
import { Landmark } from '../config/tracking.config';
import type { GestureId as AnyGestureId, GestureScore } from '../types/gesture';
import type { ReadonlyHandFrame } from '../types/tracking';
import {
  POSES,
  blend,
  buildHand,
  mirrored,
  pose,
  withNoise,
  withOccludedFinger,
  withPinch,
  type PoseSpec,
} from './fixtures';
import {
  fist,
  openPalm,
  peace,
  pinch,
  point,
  threeFingers,
  thumbsUp,
  wristRoll,
} from './recognizers';

/**
 * Independent recognizer tests (T-7.10, T-7.11).
 *
 * Every recognizer is exercised against positive, negative, borderline, occluded, noisy,
 * mirrored and transitional fixtures. The suite runs headless — no camera, no GPU, no scene —
 * which is precisely what recognizer purity (FR-REC-3) was designed to buy.
 */

type Recognizer = (hand: ReadonlyHandFrame, out: GestureScore) => void;

/** Every gesture one hand can make. */
type GestureId = Exclude<AnyGestureId, 'twoPalms'>;

const RECOGNIZERS: Record<GestureId, Recognizer> = {
  openPalm,
  pinch,
  fist,
  peace,
  threeFingers,
  thumbsUp,
  point,
  wristRoll,
};

/** Everything whose confidence describes a static hand shape. */
const POSE_RECOGNIZERS: GestureId[] = [
  'openPalm',
  'fist',
  'peace',
  'threeFingers',
  'thumbsUp',
  'point',
];

const score: GestureScore = { confidence: 0, magnitude: 0 };

function evaluate(id: GestureId, spec: PoseSpec | ReadonlyHandFrame): GestureScore {
  const hand = 'worldLandmarks' in spec ? spec : buildHand(spec);
  RECOGNIZERS[id](hand, score);
  return score;
}

const confidenceOf = (id: GestureId, spec: PoseSpec | ReadonlyHandFrame): number =>
  evaluate(id, spec).confidence;
const magnitudeOf = (id: GestureId, spec: PoseSpec | ReadonlyHandFrame): number =>
  evaluate(id, spec).magnitude;
const threshold = (id: GestureId): number => GESTURE_PARAMS[id].detectionThreshold;

const CANONICAL: [GestureId, PoseSpec][] = [
  ['openPalm', POSES.openPalm],
  ['fist', POSES.fist],
  ['peace', POSES.peace],
  ['threeFingers', POSES.threeFingers],
  ['thumbsUp', POSES.thumbsUp],
  ['point', POSES.point],
];

/* --- Positive fixtures ------------------------------------------------------------------ */

describe('recognizers — canonical poses', () => {
  for (const [id, spec] of CANONICAL) {
    it(`${id} fires on its own canonical pose`, () => {
      expect(confidenceOf(id, spec)).toBeGreaterThanOrEqual(threshold(id));
    });
  }

  it('each canonical pose is won by its own recognizer', () => {
    /* The property arbitration actually depends on: the intended recognizer must not merely
       clear its threshold, it must score highest. This is what FR-GST-8 failed before — a
       thumbs-up cleared the thumbsUp threshold while `fist` scored higher and took the frame. */
    for (const [id, spec] of CANONICAL) {
      const ranked = POSE_RECOGNIZERS.map((candidate) => ({
        candidate,
        value: confidenceOf(candidate, spec),
      })).sort((a, b) => b.value - a.value);

      expect({ pose: id, winner: ranked[0]?.candidate }).toEqual({ pose: id, winner: id });
    }
  });
});

/* --- Negative fixtures ------------------------------------------------------------------ */

describe('recognizers — negative fixtures', () => {
  it('no pose recognizer fires on a relaxed neutral hand', () => {
    const neutral = pose();
    for (const id of POSE_RECOGNIZERS) {
      expect({ id, fired: confidenceOf(id, neutral) >= threshold(id) }).toEqual({
        id,
        fired: false,
      });
    }
  });

  it('rejects every pose it is not', () => {
    for (const [poseId, spec] of CANONICAL) {
      for (const id of POSE_RECOGNIZERS) {
        if (id === poseId) continue;
        expect({ pose: poseId, id, fired: confidenceOf(id, spec) >= threshold(id) }).toEqual({
          pose: poseId,
          id,
          fired: false,
        });
      }
    }
  });

  it('openPalm accepts extended fingers held together, but scores them below a splayed palm', () => {
    /* A deliberate reversal of the earlier policy, which rejected this outright.
       Four extended fingers held together *is* an open hand, and the spawn gesture has to accept
       it — requiring splayed fingers was one of the ways a genuine open palm failed to register.
       Spread is now a shading term: it separates a confident splayed palm from a merely open one
       without vetoing either. */
    const together = pose({
      fingers: { index: 1, middle: 1, ring: 1, pinky: 1 },
      thumb: 1,
      spread: 0.1,
    });
    const splayed = pose({ ...POSES.openPalm });

    expect(confidenceOf('openPalm', together)).toBeGreaterThanOrEqual(threshold('openPalm'));
    expect(confidenceOf('openPalm', together)).toBeLessThan(confidenceOf('openPalm', splayed));
  });

  it('openPalm tolerates a bent finger, where the old conjunction did not', () => {
    /* The regression this recognizer exists to prevent. Under a seven-way `min` one relaxed ring
       finger dropped the score to that finger's extension and the gesture never fired; the mean
       costs it about a quarter. This is the single most common real-world open hand. */
    const relaxed = pose({
      ...POSES.openPalm,
      fingers: { index: 1, middle: 1, ring: 0.55, pinky: 0.8 },
    });
    expect(confidenceOf('openPalm', relaxed)).toBeGreaterThanOrEqual(threshold('openPalm'));
  });

  it('openPalm still rejects a point, which a mean alone would accept', () => {
    /* Three curled fingers and one extended averages respectably — this is what the
       "no finger fully curled" floor is for. */
    const pointing = pose({ ...POSES.point });
    expect(confidenceOf('openPalm', pointing)).toBeLessThan(threshold('openPalm'));
  });

  it('openPalm does not depend on the palm normal', () => {
    /* A deliberate reversal: on real flat-on hands MediaPipe's normal can read ~0, so gating on it
       rejected the clearest open palms (see `recordedHands.test.ts`). */
    const edgeOn = pose({ ...POSES.openPalm, facing: 0.1 });
    expect(confidenceOf('openPalm', edgeOn)).toBeGreaterThanOrEqual(threshold('openPalm'));
  });

  it('thumbsUp rejects a sideways thumb', () => {
    const sideways = pose({ ...POSES.thumbsUp, thumbAngle: 0 });
    expect(confidenceOf('thumbsUp', sideways)).toBeLessThan(threshold('thumbsUp'));
  });

  it('thumbsUp rejects a downward thumb', () => {
    const down = pose({ ...POSES.thumbsUp, thumbAngle: -Math.PI / 2 });
    expect(confidenceOf('thumbsUp', down)).toBe(0);
  });
});

/* --- Confusion pairs (FR-REC-9) --------------------------------------------------------- */

describe('recognizers — confusion pairs', () => {
  it('fist and thumbsUp are mutually exclusive by construction', () => {
    /* Regression guard for the defect that made FR-GST-8 unreachable: `thumbsUp` was defined as
       min(verticality, fistScore), so `fist` was greater or equal on every possible input and
       always won arbitration. Performing a thumbs-up fired "close all doors". */
    expect(confidenceOf('thumbsUp', POSES.thumbsUp)).toBeGreaterThan(
      confidenceOf('fist', POSES.thumbsUp),
    );
    expect(confidenceOf('fist', POSES.fist)).toBeGreaterThan(confidenceOf('thumbsUp', POSES.fist));
  });

  it('peace and threeFingers disagree on the ring finger', () => {
    expect(confidenceOf('peace', POSES.peace)).toBeGreaterThan(
      confidenceOf('threeFingers', POSES.peace),
    );
    expect(confidenceOf('threeFingers', POSES.threeFingers)).toBeGreaterThan(
      confidenceOf('peace', POSES.threeFingers),
    );
  });

  it('point and peace disagree on the middle finger', () => {
    expect(confidenceOf('point', POSES.point)).toBeGreaterThan(confidenceOf('peace', POSES.point));
    expect(confidenceOf('peace', POSES.peace)).toBeGreaterThan(confidenceOf('point', POSES.peace));
  });

  it('the loser of a confusion pair collapses rather than trailing narrowly', () => {
    /* Arbitration between near-equal scores is decided by noise. Construction-based exclusivity
       means the loser goes to zero, not to "just below". */
    expect(confidenceOf('fist', POSES.thumbsUp)).toBeLessThan(0.1);
    expect(confidenceOf('threeFingers', POSES.peace)).toBeLessThan(0.1);
  });
});

/* --- Borderline confidence -------------------------------------------------------------- */

describe('recognizers — borderline confidence', () => {
  it('confidence rises monotonically with finger extension', () => {
    let previous = -1;
    for (const extension of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      const value = confidenceOf(
        'point',
        pose({ fingers: { index: extension, middle: 0, ring: 0, pinky: 0 }, thumb: 0.3 }),
      );
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
  });

  it('sits below threshold at the boundary and above past it', () => {
    const below = pose({ fingers: { index: 0.65, middle: 0, ring: 0, pinky: 0 }, thumb: 0.3 });
    const above = pose({ fingers: { index: 0.95, middle: 0, ring: 0, pinky: 0 }, thumb: 0.3 });
    expect(confidenceOf('point', below)).toBeLessThan(threshold('point'));
    expect(confidenceOf('point', above)).toBeGreaterThanOrEqual(threshold('point'));
  });

  it('reports pinch as a continuous strength, not a boolean', () => {
    const distances = [0.3, 0.45, 0.6, 0.75, 0.95];
    const strengths = distances.map((d) =>
      magnitudeOf('pinch', withPinch(buildHand(POSES.pinchOpen), d)),
    );

    expect(strengths[0]).toBeCloseTo(1, 5);
    expect(strengths[strengths.length - 1]).toBeCloseTo(0, 5);
    for (let i = 1; i < strengths.length; i++) {
      expect(strengths[i]!).toBeLessThan(strengths[i - 1]!);
    }
  });
});

/* --- Handedness and scale --------------------------------------------------------------- */

describe('recognizers — left and right hands', () => {
  it('scores pose recognizers identically on both hands', () => {
    /* Every pose measurement is a distance normalized by palm span, so mirroring the geometry
       must not move any of them. */
    for (const [id, spec] of CANONICAL) {
      expect(confidenceOf(id, mirrored(spec))).toBeCloseTo(confidenceOf(id, spec), 6);
    }
  });
});

describe('recognizers — scale invariance (FR-REC-5)', () => {
  it('is unchanged when the whole hand is scaled', () => {
    /* A hand nearer the camera is geometrically larger. Because every distance is divided by
       palm span, confidence must not move. */
    for (const factor of [0.6, 1, 1.8]) {
      const hand = buildHand(POSES.peace);
      for (let i = 0; i < hand.worldLandmarks.length; i++) {
        hand.worldLandmarks[i] = (hand.worldLandmarks[i] ?? 0) * factor;
      }
      hand.palmSpan *= factor;
      expect(confidenceOf('peace', hand)).toBeCloseTo(confidenceOf('peace', POSES.peace), 5);
    }
  });
});

/* --- Noise and occlusion ---------------------------------------------------------------- */

describe('recognizers — noisy landmarks', () => {
  it('still recognizes a canonical pose under realistic jitter', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const noisy = withNoise(buildHand(POSES.peace), 0.002, seed);
      expect({ seed, fired: confidenceOf('peace', noisy) >= threshold('peace') }).toEqual({
        seed,
        fired: true,
      });
    }
  });

  it('degrades rather than flipping to a different gesture under heavy jitter', () => {
    /* The failure that matters is not a missed gesture — it is confidently reporting the wrong
       one, which fires an action the user never asked for (FR-REC-1). */
    for (let seed = 1; seed <= 12; seed++) {
      const noisy = withNoise(buildHand(POSES.thumbsUp), 0.006, seed);
      expect({ seed, fist: confidenceOf('fist', noisy) >= threshold('fist') }).toEqual({
        seed,
        fist: false,
      });
    }
  });
});

describe('recognizers — partial occlusion', () => {
  it('does not report an open palm when a finger is occluded toward the palm', () => {
    const occluded = withOccludedFinger(buildHand(POSES.openPalm), 'ring');
    expect(confidenceOf('openPalm', occluded)).toBeLessThan(threshold('openPalm'));
  });

  it('resolves an occluded ring finger to exactly one gesture, never both', () => {
    /* When the ring finger is hidden and the model reports it near the palm, the hand *is*
       geometrically a peace sign — there is no information in the landmarks that distinguishes
       the two, so no recognizer can be expected to. Occlusion is mitigated upstream by tracking
       confidence (FR-TRK-5) and downstream by the hold window, not by recognizer geometry.
       What the recognizers must guarantee is that the pair stays mutually exclusive, so the
       result is one unambiguous gesture rather than two competing ones. */
    const occluded = withOccludedFinger(buildHand(POSES.threeFingers), 'ring', 0.5);
    const firing = POSE_RECOGNIZERS.filter((id) => confidenceOf(id, occluded) >= threshold(id));
    expect(firing).toHaveLength(1);
    expect(confidenceOf('threeFingers', occluded)).toBeLessThan(threshold('threeFingers'));
  });

  it('point survives occlusion of an already-curled finger', () => {
    const occluded = withOccludedFinger(buildHand(POSES.point), 'pinky');
    expect(confidenceOf('point', occluded)).toBeGreaterThanOrEqual(threshold('point'));
  });
});

/* --- Transitions and rapid motion ------------------------------------------------------- */

describe('recognizers — gesture transitions', () => {
  it('passes through a low-confidence band between two gestures', () => {
    /* Nothing should fire mid-transition; that band is what the evaluator's hold window relies
       on to reject accidental activation. */
    const midpoint = blend(POSES.fist, POSES.openPalm, 0.5);
    for (const id of POSE_RECOGNIZERS) {
      expect({ id, fired: confidenceOf(id, midpoint) >= threshold(id) }).toEqual({
        id,
        fired: false,
      });
    }
  });

  it('never reports two pose gestures simultaneously along a transition', () => {
    for (let step = 0; step <= 20; step++) {
      const spec = blend(POSES.peace, POSES.threeFingers, step / 20);
      const firing = POSE_RECOGNIZERS.filter((id) => confidenceOf(id, spec) >= threshold(id));
      expect({ step, firing: firing.length }).toEqual({ step, firing: Math.min(firing.length, 1) });
    }
  });

  it('tracks a rapid open-to-fist motion without ambiguity', () => {
    /* Ten frames from fully open to fully closed — the speed of a deliberate grab. */
    for (let step = 0; step <= 10; step++) {
      const spec = blend(POSES.openPalm, POSES.fist, step / 10);
      const firing = POSE_RECOGNIZERS.filter((id) => confidenceOf(id, spec) >= threshold(id));
      expect({ step, count: firing.length }).toEqual({ step, count: Math.min(firing.length, 1) });
    }
  });
});

/* --- Wrist roll ------------------------------------------------------------------------- */

describe('wristRoll', () => {
  it('reports a signed angle, not a magnitude', () => {
    /* The earlier implementation returned `Math.abs(palm.right.y)`, so rotating the wrist left
       and right produced identical output and the vehicle could only ever rotate one way. */
    const clockwise = magnitudeOf('wristRoll', pose({ roll: 0.6 }));
    const anticlockwise = magnitudeOf('wristRoll', pose({ roll: -0.6 }));

    expect(clockwise).toBeCloseTo(0.6, 5);
    expect(anticlockwise).toBeCloseTo(-0.6, 5);
    expect(Math.sign(clockwise)).not.toBe(Math.sign(anticlockwise));
  });

  it('reports low confidence when the palm is edge-on and roll is ill-defined', () => {
    const edgeOn = buildHand(pose({ roll: 0.4 }));
    edgeOn.palm.right.x = 0.05;
    edgeOn.palm.right.y = 0.02;
    expect(confidenceOf('wristRoll', edgeOn)).toBeLessThan(0.5);
  });

  it('reports high confidence when the palm faces the camera', () => {
    expect(confidenceOf('wristRoll', pose({ roll: 0.3 }))).toBeGreaterThanOrEqual(
      threshold('wristRoll'),
    );
  });
});

/* --- Purity (FR-REC-3) ------------------------------------------------------------------ */

describe('recognizers — purity', () => {
  it('does not mutate the hand frame', () => {
    const hand = buildHand(POSES.openPalm);
    const before = Array.from(hand.worldLandmarks);
    for (const id of Object.keys(RECOGNIZERS) as GestureId[]) {
      RECOGNIZERS[id](hand, score);
    }
    expect(Array.from(hand.worldLandmarks)).toEqual(before);
  });

  it('is deterministic across repeated evaluation', () => {
    const hand = buildHand(POSES.peace);
    const first = confidenceOf('peace', hand);
    for (let i = 0; i < 50; i++) {
      expect(confidenceOf('peace', hand)).toBe(first);
    }
  });

  it('always writes a confidence within [0,1]', () => {
    const specs = [POSES.openPalm, POSES.fist, POSES.peace, POSES.point, pose(), POSES.thumbsUp];
    for (const spec of specs) {
      for (const id of Object.keys(RECOGNIZERS) as GestureId[]) {
        const value = confidenceOf(id, spec);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });
});

/* --- Pinching the way people do ------------------------------------------------------------- */

describe('recognizers — pinch on a relaxed hand', () => {
  const relaxed = pose({
    fingers: { index: 0.2, middle: 0.2, ring: 0.1, pinky: 0.1 },
    thumb: 0.8,
    thumbAngle: 0,
  });

  it('takes hold with a bent index finger', () => {
    expect(confidenceOf('pinch', withPinch(buildHand(relaxed), 0.35))).toBeGreaterThanOrEqual(
      GESTURE_PARAMS.pinch.detectionThreshold,
    );
  });

  it('is not undone by a centimetre and a half of error in depth', () => {
    const hand = withPinch(buildHand(relaxed), 0.4);
    hand.worldLandmarks[Landmark.ThumbTip * 3 + 2]! += 0.015;
    expect(confidenceOf('pinch', hand)).toBeGreaterThanOrEqual(
      GESTURE_PARAMS.pinch.detectionThreshold,
    );
  });

  it('is not a fist', () => {
    expect(confidenceOf('fist', withPinch(buildHand(relaxed), 0.3))).toBeLessThan(
      GESTURE_PARAMS.fist.detectionThreshold,
    );
  });
});

import { describe, expect, it } from 'vitest';
import { GESTURE_PARAMS } from '../config/gesture.config';
import type { GestureId, GestureScore } from '../types/gesture';
import type { ReadonlyHandFrame } from '../types/tracking';
import { POSES, blend, buildHand, pose } from './fixtures';
import { GestureEvaluator } from './GestureEvaluator';
import { gestureRegistry, type GestureRecognizer } from './GestureRegistry';

/**
 * Evaluator tests (T-7.8).
 *
 * Temporal behaviour is driven by a synthetic clock rather than real time, so hold windows,
 * cooldowns and hysteresis are verified deterministically and instantly instead of by a soak
 * test that quietly stops being run.
 */

const HAND = buildHand(POSES.peace);

/** A recognizer whose confidence and magnitude are set by the test. */
function stub(
  id: GestureId,
  kind: GestureRecognizer['kind'],
  read: () => { confidence: number; magnitude: number },
): GestureRecognizer {
  return {
    id,
    kind,
    evaluate: (_hand: ReadonlyHandFrame, out: GestureScore) => {
      const value = read();
      out.confidence = value.confidence;
      out.magnitude = value.magnitude;
    },
  };
}

/** Runs the evaluator for `durationMs` at 60 Hz, returning every discrete fire timestamp. */
function runFor(
  evaluator: GestureEvaluator,
  recognizers: readonly GestureRecognizer[],
  durationMs: number,
  startAt = 0,
  hand: ReadonlyHandFrame = HAND,
): number[] {
  const fires: number[] = [];
  /* Seed from the evaluator's current state, not from -1. Starting fresh would re-report a fire
     from an earlier call as though it had just happened, which made three of these tests
     accuse the evaluator of double-firing when the helper was double-counting. */
  let lastSeen = evaluator.state.lastDiscreteAt;
  const steps = Math.round(durationMs / 16.6667);
  for (let i = 0; i <= steps; i++) {
    const now = startAt + i * 16.6667;
    const state = evaluator.evaluate(hand, recognizers, now);
    if (state.lastDiscrete !== null && state.lastDiscreteAt !== lastSeen) {
      lastSeen = state.lastDiscreteAt;
      fires.push(state.lastDiscreteAt);
    }
  }
  return fires;
}

describe('GestureEvaluator — edge triggering (FR-REC-7)', () => {
  it('fires a held discrete gesture exactly once', () => {
    /* Regression guard: without an arm latch, `#since` stayed satisfied after firing and the
       gesture re-fired every time its cooldown expired — a held peace sign fired ten times in
       6.4 seconds, repeatedly re-opening the passenger door. */
    const evaluator = new GestureEvaluator();
    const recognizers = [stub('peace', 'discrete', () => ({ confidence: 1, magnitude: 0 }))];

    const fires = runFor(evaluator, recognizers, 10_000);

    expect(fires).toHaveLength(1);
  });

  it('re-arms only after the gesture is released', () => {
    let confidence = 1;
    const evaluator = new GestureEvaluator();
    const recognizers = [stub('peace', 'discrete', () => ({ confidence, magnitude: 0 }))];

    const first = runFor(evaluator, recognizers, 1000);
    expect(first).toHaveLength(1);

    /* Release below the release threshold, then perform it again. */
    confidence = 0;
    runFor(evaluator, recognizers, 500, 1000);
    confidence = 1;
    const second = runFor(evaluator, recognizers, 1500, 1500);

    expect(second).toHaveLength(1);
  });

  it('waits for the hold window before firing', () => {
    const evaluator = new GestureEvaluator();
    const recognizers = [stub('peace', 'discrete', () => ({ confidence: 1, magnitude: 0 }))];

    const fires = runFor(evaluator, recognizers, 1000);

    expect(fires[0]).toBeGreaterThanOrEqual(GESTURE_PARAMS.peace.holdMs);
  });
});

describe('GestureEvaluator — cooldown is per gesture', () => {
  it('does not let one gesture delay a different one', () => {
    /* A shared `lastDiscreteAt` meant any gesture's cooldown gated every other gesture: after an
       open palm (1500 ms cooldown) a peace sign was swallowed for up to a second and a half. */
    let active: GestureId = 'openPalm';
    const recognizers = [
      stub('openPalm', 'discrete', () => ({
        confidence: active === 'openPalm' ? 1 : 0,
        magnitude: 0,
      })),
      stub('peace', 'discrete', () => ({ confidence: active === 'peace' ? 1 : 0, magnitude: 0 })),
    ];
    const evaluator = new GestureEvaluator();

    const palmFires = runFor(evaluator, recognizers, 900);
    expect(palmFires).toHaveLength(1);

    /* Switch immediately; peace must fire after its own 200 ms hold, not after openPalm's
       1500 ms cooldown. */
    active = 'peace';
    const peaceFires = runFor(evaluator, recognizers, 600, 900);

    expect(peaceFires).toHaveLength(1);
    expect(peaceFires[0]! - palmFires[0]!).toBeLessThan(GESTURE_PARAMS.openPalm.cooldownMs);
  });

  it('still blocks the same gesture from repeating within its cooldown', () => {
    let confidence = 1;
    const evaluator = new GestureEvaluator();
    const recognizers = [stub('peace', 'discrete', () => ({ confidence, magnitude: 0 }))];

    /* Fires once the 200 ms hold elapses. */
    const first = runFor(evaluator, recognizers, 400);
    expect(first).toHaveLength(1);
    const firedAt = first[0]!;

    /* Release, then immediately re-perform. The re-arm and hold both complete well inside the
       600 ms cooldown, so nothing may fire. */
    confidence = 0;
    runFor(evaluator, recognizers, 80, firedAt);
    confidence = 1;
    const second = runFor(evaluator, recognizers, 260, firedAt + 80);

    expect(second).toHaveLength(0);
    /* And it does fire once the cooldown has genuinely elapsed. */
    const third = runFor(evaluator, recognizers, 400, firedAt + 340);
    expect(third).toHaveLength(1);
    expect(third[0]! - firedAt).toBeGreaterThanOrEqual(GESTURE_PARAMS.peace.cooldownMs);
  });
});

describe('GestureEvaluator — magnitude attribution', () => {
  it('reports the winning recognizer’s magnitude, not the last one evaluated', () => {
    /* The scratch score was read after the scoring loop, so `activeMagnitude` carried whichever
       recognizer ran last. Pinch strength reported the wrist-roll angle. */
    const recognizers = [
      stub('pinch', 'continuous', () => ({ confidence: 0.95, magnitude: 0.9 })),
      stub('wristRoll', 'continuous', () => ({ confidence: 0.1, magnitude: 0.11 })),
    ];
    const evaluator = new GestureEvaluator();

    let state = evaluator.evaluate(HAND, recognizers, 0);
    for (let i = 1; i < 40; i++) state = evaluator.evaluate(HAND, recognizers, i * 16.6667);

    expect(state.active).toBe('pinch');
    expect(state.activeMagnitude).toBeCloseTo(0.9, 5);
  });
});

describe('GestureEvaluator — hysteresis (FR-REC-4)', () => {
  it('keeps an incumbent that is above its release threshold', () => {
    /* Arbitrating on raw confidence alone drops a valid held gesture the moment a neighbour
       edges past it, which is the flicker hysteresis exists to prevent. */
    const recognizers = [
      stub('peace', 'discrete', () => ({ confidence: 0.6, magnitude: 0 })),
      stub('threeFingers', 'discrete', () => ({ confidence: 0.65, magnitude: 0 })),
    ];
    const evaluator = new GestureEvaluator();

    /* Establish peace as the active gesture while it is clearly winning. */
    const rising = [
      stub('peace', 'discrete', () => ({ confidence: 0.95, magnitude: 0 })),
      stub('threeFingers', 'discrete', () => ({ confidence: 0, magnitude: 0 })),
    ];
    for (let i = 0; i < 30; i++) evaluator.evaluate(HAND, rising, i * 16.6667);
    expect(evaluator.state.active).toBe('peace');

    /* Now the challenger edges ahead but stays under its own detection threshold. */
    let state = evaluator.state;
    for (let i = 30; i < 90; i++) state = evaluator.evaluate(HAND, recognizers, i * 16.6667);

    expect(state.active).toBe('peace');
  });

  it('releases when the incumbent falls below its release threshold', () => {
    let confidence = 0.95;
    const recognizers = [stub('peace', 'discrete', () => ({ confidence, magnitude: 0 }))];
    const evaluator = new GestureEvaluator();

    for (let i = 0; i < 30; i++) evaluator.evaluate(HAND, recognizers, i * 16.6667);
    expect(evaluator.state.active).toBe('peace');

    confidence = 0.2;
    let state = evaluator.state;
    for (let i = 30; i < 90; i++) state = evaluator.evaluate(HAND, recognizers, i * 16.6667);

    expect(state.active).toBeNull();
  });
});

describe('GestureEvaluator — arbitration', () => {
  it('never reports more than one active gesture (FR-REC-6)', () => {
    const recognizers = [
      stub('peace', 'discrete', () => ({ confidence: 0.9, magnitude: 0 })),
      stub('threeFingers', 'discrete', () => ({ confidence: 0.9, magnitude: 0 })),
      stub('fist', 'discrete', () => ({ confidence: 0.9, magnitude: 0 })),
    ];
    const evaluator = new GestureEvaluator();

    /* Three recognizers tied at the same confidence. Arbitration must settle on one and hold it,
       rather than alternating between equals from frame to frame. */
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const state = evaluator.evaluate(HAND, recognizers, i * 16.6667);
      seen.add(state.active ?? 'none');
    }

    expect(seen.size).toBe(1);
    expect([...seen][0]).toBe('fist');
  });

  it('breaks exact ties by configured priority, not registration order', () => {
    /* `fist` outranks `threeFingers` in GESTURE_PRIORITY; it is registered last here on purpose. */
    const recognizers = [
      stub('threeFingers', 'discrete', () => ({ confidence: 0.9, magnitude: 0 })),
      stub('fist', 'discrete', () => ({ confidence: 0.9, magnitude: 0 })),
    ];
    const evaluator = new GestureEvaluator();

    let state = evaluator.evaluate(HAND, recognizers, 0);
    for (let i = 1; i < 40; i++) state = evaluator.evaluate(HAND, recognizers, i * 16.6667);

    expect(state.active).toBe('fist');
  });

  it('reports nothing when every recognizer is below threshold', () => {
    const recognizers = [stub('peace', 'discrete', () => ({ confidence: 0.5, magnitude: 0 }))];
    const evaluator = new GestureEvaluator();

    let state = evaluator.evaluate(HAND, recognizers, 0);
    for (let i = 1; i < 40; i++) state = evaluator.evaluate(HAND, recognizers, i * 16.6667);

    expect(state.active).toBeNull();
  });
});

describe('GestureEvaluator — lifecycle', () => {
  it('reset clears the hold so a gesture spanning a tracking loss cannot fire late', () => {
    const evaluator = new GestureEvaluator();
    const recognizers = [stub('peace', 'discrete', () => ({ confidence: 1, magnitude: 0 }))];

    /* Part-way through the hold window, tracking drops. */
    evaluator.evaluate(HAND, recognizers, 0);
    evaluator.evaluate(HAND, recognizers, 100);
    evaluator.reset();

    const fires = runFor(evaluator, recognizers, 150, 200);
    expect(fires).toHaveLength(0);
  });

  it('keeps two hands independent', () => {
    /* One evaluator per hand. A shared instance would apply one hand's hold timer and cooldown
       to the other's gestures (FR-TRK-1). */
    const left = new GestureEvaluator();
    const right = new GestureEvaluator();
    const recognizers = [stub('peace', 'discrete', () => ({ confidence: 1, magnitude: 0 }))];

    const leftFires = runFor(left, recognizers, 600);
    const rightFires = runFor(right, recognizers, 600);

    expect(leftFires).toHaveLength(1);
    expect(rightFires).toHaveLength(1);
  });
});

describe('GestureEvaluator — end to end with real recognizers', () => {
  it('recognizes a held peace sign from fixtures and fires once', () => {
    const evaluator = new GestureEvaluator();
    const hand = buildHand(POSES.peace);

    const fires = runFor(evaluator, gestureRegistry, 3000, 0, hand);

    expect(evaluator.state.active).toBe('peace');
    expect(fires).toHaveLength(1);
  });

  it('fires thumbsUp — not fist — on a thumbs-up fixture', () => {
    /* The end-to-end guard for FR-GST-8. Before the recognizer fix this fired `fist`, meaning
       "start engine" performed "close all doors". */
    const evaluator = new GestureEvaluator();
    const hand = buildHand(POSES.thumbsUp);

    runFor(evaluator, gestureRegistry, 3000, 0, hand);

    expect(evaluator.state.lastDiscrete).toBe('thumbsUp');
  });

  it('does not fire anything while transitioning between gestures', () => {
    const evaluator = new GestureEvaluator();
    let fired = 0;
    let lastSeen = -1;

    /* Sweep slowly enough that every intermediate shape gets many frames — the worst case for
       accidental activation. */
    for (let step = 0; step <= 60; step++) {
      const hand = buildHand(blend(POSES.fist, POSES.openPalm, step / 60));
      const state = evaluator.evaluate(hand, gestureRegistry, step * 16.6667);
      if (state.lastDiscrete !== null && state.lastDiscreteAt !== lastSeen) {
        lastSeen = state.lastDiscreteAt;
        fired++;
      }
    }

    /* Fist at the start and open palm at the end are legitimate; nothing else may fire. */
    expect(fired).toBeLessThanOrEqual(2);
  });

  it('produces no discrete fire from a neutral relaxed hand', () => {
    const evaluator = new GestureEvaluator();
    const fires = runFor(evaluator, gestureRegistry, 5000, 0, buildHand(pose()));
    expect(fires).toHaveLength(0);
  });
});

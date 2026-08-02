import { bench, describe } from 'vitest';
import { LANDMARK_COUNT, ONE_EURO_CONFIG } from '../config/tracking.config';
import { POSES, blend, buildHand } from '../gestures/fixtures';
import { GestureEvaluator } from '../gestures/GestureEvaluator';
import { gestureRegistry } from '../gestures/GestureRegistry';
import {
  fist,
  openPalm,
  peace,
  pinch,
  point,
  threeFingers,
  thumbsUp,
  wristRoll,
} from '../gestures/recognizers';
import { IntentQueue } from '../intent/IntentQueue';
import { IntentResolver } from '../intent/IntentResolver';
import { OneEuroFilter } from '../perception/OneEuroFilter';
import type { GestureScore, GestureState } from '../types/gesture';

/**
 * Input-pipeline benchmarks (T-7.13, B-5).
 *
 * B-5 allows **2.0 ms per frame** for everything input-related on the main thread, sub-allocated
 * in PERFORMANCE_BUDGET §7 as 0.6 ms for all recognizers across both hands and 0.2 ms for
 * arbitration and temporal gating.
 *
 * Run with `npm run bench`. These are deliberately excluded from `npm run test`: timing
 * assertions are flaky under CI contention, and a flaky gate gets ignored. The deterministic
 * half of the same guarantee — that none of this allocates — is asserted in the ordinary test
 * suite via pool identity and counters, which cannot drift with machine load.
 *
 * Fixtures stand in for recorded hands. Recognizer cost is dominated by landmark arithmetic,
 * which is identical whether the numbers came from MediaPipe or from the fixture builder, so
 * these figures transfer; only threshold *tuning* needs real hands.
 */

const HANDS = {
  openPalm: buildHand(POSES.openPalm),
  fist: buildHand(POSES.fist),
  peace: buildHand(POSES.peace),
  thumbsUp: buildHand(POSES.thumbsUp),
  point: buildHand(POSES.point),
  midTransition: buildHand(blend(POSES.fist, POSES.openPalm, 0.5)),
};

const SWEEP = Object.values(HANDS);
const score: GestureScore = { confidence: 0, magnitude: 0 };

describe('recognizers — individual', () => {
  const cases = [
    ['openPalm', openPalm],
    ['pinch', pinch],
    ['fist', fist],
    ['peace', peace],
    ['threeFingers', threeFingers],
    ['thumbsUp', thumbsUp],
    ['point', point],
    ['wristRoll', wristRoll],
  ] as const;

  for (const [name, recognizer] of cases) {
    bench(name, () => {
      for (let i = 0; i < SWEEP.length; i++) {
        recognizer(SWEEP[i]!, score);
      }
    });
  }
});

describe('recognizers — full registry', () => {
  bench('all eight, one hand', () => {
    for (let i = 0; i < gestureRegistry.length; i++) {
      gestureRegistry[i]!.evaluate(HANDS.peace, score);
    }
  });

  bench('all eight, two hands', () => {
    for (let i = 0; i < gestureRegistry.length; i++) {
      gestureRegistry[i]!.evaluate(HANDS.peace, score);
      gestureRegistry[i]!.evaluate(HANDS.openPalm, score);
    }
  });
});

describe('evaluator', () => {
  const evaluator = new GestureEvaluator();
  let clock = 0;

  bench('evaluate — scoring, smoothing, arbitration, gating', () => {
    clock += 16.6667;
    evaluator.evaluate(HANDS.peace, gestureRegistry, clock);
  });

  const twoHands = [new GestureEvaluator(), new GestureEvaluator()];
  bench('evaluate — two hands', () => {
    clock += 16.6667;
    twoHands[0]!.evaluate(HANDS.peace, gestureRegistry, clock);
    twoHands[1]!.evaluate(HANDS.openPalm, gestureRegistry, clock);
  });

  const transitioning = new GestureEvaluator();
  bench('evaluate — mid-transition, worst case for arbitration', () => {
    clock += 16.6667;
    transitioning.evaluate(HANDS.midTransition, gestureRegistry, clock);
  });
});

describe('One Euro filter', () => {
  /* One filter per landmark component — the real deployment shape. */
  const components = LANDMARK_COUNT * 3;
  const filters: OneEuroFilter[] = [];
  for (let i = 0; i < components; i++) {
    filters.push(
      new OneEuroFilter(
        ONE_EURO_CONFIG.minCutoff,
        ONE_EURO_CONFIG.beta,
        ONE_EURO_CONFIG.derivativeCutoff,
      ),
    );
  }
  const source = HANDS.peace.worldLandmarks;
  let sampleClock = 0;

  bench('filter one landmark component', () => {
    sampleClock += 33.3;
    filters[0]!.filter(source[0] ?? 0, sampleClock);
  });

  bench('filter a whole hand (63 components)', () => {
    sampleClock += 33.3;
    for (let i = 0; i < components; i++) {
      filters[i]!.filter(source[i] ?? 0, sampleClock);
    }
  });

  bench('filter two hands (126 components)', () => {
    sampleClock += 33.3;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < components; i++) {
        filters[i]!.filter(source[i] ?? 0, sampleClock);
      }
    }
  });
});

describe('intent queue', () => {
  const queue = new IntentQueue();

  bench('emit and drain one intent', () => {
    queue.spawnVehicle();
    queue.drain(() => undefined);
  });

  bench('emit and drain five mixed intents', () => {
    queue.spawnVehicle();
    queue.setDoorTarget('doorDriver', 1);
    queue.startEngine();
    queue.selectPart('body');
    queue.rotateVehicle(0.1, 0.05);
    queue.drain(() => undefined);
  });

  const resolver = new IntentResolver();
  const resolverQueue = new IntentQueue();
  const state: GestureState = {
    active: 'openPalm',
    activeConfidence: 1,
    activeMagnitude: 0,
    lastDiscrete: 'openPalm',
    lastDiscreteAt: 0,
  };
  let fireClock = 0;

  bench('resolve — steady state, no new gesture', () => {
    resolver.resolve(state, resolverQueue);
    resolverQueue.drain(() => undefined);
  });

  bench('resolve — a new gesture every call', () => {
    fireClock += 1;
    state.lastDiscreteAt = fireClock;
    resolver.resolve(state, resolverQueue);
    resolverQueue.drain(() => undefined);
  });
});

describe('whole input pipeline', () => {
  /* The realistic per-frame shape: two hands scored, arbitrated, gated and resolved. */
  const evaluators = [new GestureEvaluator(), new GestureEvaluator()];
  const resolver = new IntentResolver();
  const queue = new IntentQueue();
  let clock = 0;

  bench('one frame, two hands, end to end', () => {
    clock += 16.6667;
    const left = evaluators[0]!.evaluate(HANDS.peace, gestureRegistry, clock);
    evaluators[1]!.evaluate(HANDS.openPalm, gestureRegistry, clock);
    resolver.resolve(left, queue);
    queue.drain(() => undefined);
  });
});

import { describe, expect, it } from 'vitest';
import type { GestureId, GestureState } from '../types/gesture';
import type { Intent } from '../types/intent';
import { IntentQueue } from './IntentQueue';
import { IntentResolver } from './IntentResolver';

/** A gesture state as the evaluator would leave it after firing `id` at `at`. */
function fired(id: GestureId, at: number): GestureState {
  return {
    active: id,
    activeConfidence: 1,
    activeMagnitude: 0,
    lastDiscrete: id,
    lastDiscreteAt: at,
  };
}

function drain(queue: IntentQueue): Intent['type'][] {
  const types: Intent['type'][] = [];
  queue.drain((intent) => types.push(intent.type));
  return types;
}

describe('IntentResolver — edge detection', () => {
  it('emits exactly one intent per gesture occurrence', () => {
    /* `lastDiscrete` is sticky and never cleared by the evaluator, so reading it directly emits
       the same intent on every subsequent frame — one open palm produced a SPAWN_VEHICLE sixty
       times a second, forever. */
    const resolver = new IntentResolver();
    const queue = new IntentQueue();
    const state = fired('openPalm', 500);

    let total = 0;
    for (let frame = 0; frame < 600; frame++) {
      resolver.resolve(state, queue);
      total += queue.size;
      queue.clear();
    }

    expect(total).toBe(1);
  });

  it('emits again when the same gesture fires a second time', () => {
    const resolver = new IntentResolver();
    const queue = new IntentQueue();

    resolver.resolve(fired('openPalm', 500), queue);
    expect(drain(queue)).toEqual(['SPAWN_VEHICLE']);

    for (let i = 0; i < 30; i++) resolver.resolve(fired('openPalm', 500), queue);
    expect(drain(queue)).toEqual([]);

    /* A new occurrence carries a new timestamp. */
    resolver.resolve(fired('openPalm', 2200), queue);
    expect(drain(queue)).toEqual(['SPAWN_VEHICLE']);
  });

  it('emits nothing before any gesture has fired', () => {
    const resolver = new IntentResolver();
    const queue = new IntentQueue();
    const idle: GestureState = {
      active: null,
      activeConfidence: 0,
      activeMagnitude: 0,
      lastDiscrete: null,
      lastDiscreteAt: 0,
    };

    for (let i = 0; i < 100; i++) resolver.resolve(idle, queue);
    expect(queue.size).toBe(0);
  });

  it('reset clears edge history so a pre-loss gesture cannot replay', () => {
    const resolver = new IntentResolver();
    const queue = new IntentQueue();

    resolver.resolve(fired('thumbsUp', 900), queue);
    expect(drain(queue)).toEqual(['START_ENGINE']);

    resolver.reset();
    /* After a reset the same state is treated as new — which is why `reset` is called on
       tracking loss and not casually. */
    resolver.resolve(fired('thumbsUp', 900), queue);
    expect(drain(queue)).toEqual(['START_ENGINE']);
  });
});

describe('IntentResolver — gesture to intent mapping', () => {
  const cases: [GestureId, Intent['type'][]][] = [
    ['openPalm', ['SPAWN_VEHICLE']],
    ['fist', ['DISMISS_VEHICLE']],
    ['twoPalms', ['TOGGLE_PANELS']],
    ['thumbsUp', ['START_ENGINE']],
    ['peace', ['SET_DOOR_TARGET']],
    ['threeFingers', ['SET_DOOR_TARGET']],
    /* Continuous gestures and channels never appear as discrete events. */
    ['pinch', []],
    ['point', []],
    ['wristRoll', []],
  ];

  for (const [gesture, expected] of cases) {
    it(`maps ${gesture} to ${expected.join(', ') || 'nothing'}`, () => {
      const resolver = new IntentResolver();
      const queue = new IntentQueue();
      resolver.resolve(fired(gesture, 100), queue);
      expect(drain(queue)).toEqual(expected);
    });
  }

  it('routes peace to the passenger door and three fingers to the driver door', () => {
    const resolver = new IntentResolver();
    const queue = new IntentQueue();

    resolver.resolve(fired('peace', 100), queue);
    let door: string | undefined;
    queue.drain((intent) => {
      if (intent.type === 'SET_DOOR_TARGET') door = intent.door;
    });
    expect(door).toBe('doorPassenger');

    resolver.resolve(fired('threeFingers', 900), queue);
    queue.drain((intent) => {
      if (intent.type === 'SET_DOOR_TARGET') door = intent.door;
    });
    expect(door).toBe('doorDriver');
  });

  it('does not allocate across a long session', () => {
    const resolver = new IntentResolver();
    const queue = new IntentQueue();
    const warmed = queue.allocated;

    for (let i = 0; i < 500; i++) {
      resolver.resolve(fired(i % 2 === 0 ? 'openPalm' : 'fist', i * 100), queue);
      queue.drain(() => undefined);
    }

    expect(queue.allocated).toBe(warmed);
  });
});

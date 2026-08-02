import { describe, expect, it } from 'vitest';
import type { Intent } from '../types/intent';
import { IntentQueue } from './IntentQueue';

/**
 * Pooled queue verification (T-7.12, NFR-PRF-2, B-14).
 *
 * These tests assert **object identity**, not just a counter. An earlier implementation exposed
 * an `allocated` getter backed by a pool that was never acquired from, so the number was
 * permanently flat while the resolver allocated a literal on every push — a test asserting
 * "allocations stayed flat" passed while the guarantee was entirely absent.
 *
 * Identity is the property that cannot be faked: if the same object comes back out on a later
 * frame, it was genuinely recycled.
 */

function collect(queue: IntentQueue): Intent[] {
  const seen: Intent[] = [];
  queue.drain((intent) => seen.push(intent));
  return seen;
}

describe('IntentQueue — real recycling', () => {
  it('hands back the same object on a later frame', () => {
    const queue = new IntentQueue();

    queue.spawnVehicle();
    const [first] = collect(queue);

    queue.spawnVehicle();
    const [second] = collect(queue);

    /* Identity, not equality. This is the assertion the previous design could not make. */
    expect(second).toBe(first);
  });

  it('recycles every intent type independently', () => {
    const queue = new IntentQueue();

    queue.spawnVehicle();
    queue.startEngine();
    queue.closeAllDoors();
    const firstPass = collect(queue);

    queue.spawnVehicle();
    queue.startEngine();
    queue.closeAllDoors();
    const secondPass = collect(queue);

    expect(secondPass[0]).toBe(firstPass[0]);
    expect(secondPass[1]).toBe(firstPass[1]);
    expect(secondPass[2]).toBe(firstPass[2]);
  });

  it('does not allocate during steady-state operation', () => {
    const queue = new IntentQueue();
    const warmed = queue.allocated;
    expect(warmed).toBeGreaterThan(0);

    /* 600 frames — ten seconds of continuous interaction. */
    for (let frame = 0; frame < 600; frame++) {
      queue.spawnVehicle();
      queue.setDoorTarget('doorDriver', 1);
      queue.startEngine();
      queue.drain(() => undefined);
    }

    expect(queue.allocated).toBe(warmed);
  });

  it('grows only when demand exceeds the warmed capacity, then stays flat', () => {
    const queue = new IntentQueue(2);
    const warmed = queue.allocated;

    /* Five of one type in a single frame against a warm capacity of two. */
    for (let i = 0; i < 5; i++) queue.spawnVehicle();
    const afterBurst = queue.allocated;
    expect(afterBurst).toBeGreaterThan(warmed);

    queue.drain(() => undefined);

    /* The pool now holds five; repeating the burst must not allocate again. */
    for (let repeat = 0; repeat < 50; repeat++) {
      for (let i = 0; i < 5; i++) queue.spawnVehicle();
      queue.drain(() => undefined);
    }
    expect(queue.allocated).toBe(afterBurst);
  });

  it('recycles on clear as well as on drain', () => {
    const queue = new IntentQueue();
    const warmed = queue.allocated;

    for (let frame = 0; frame < 200; frame++) {
      queue.spawnVehicle();
      queue.grabEnd();
      queue.clear();
    }

    expect(queue.allocated).toBe(warmed);
    expect(queue.size).toBe(0);
  });
});

describe('IntentQueue — correctness of recycled payloads', () => {
  it('carries the values each emit method was given', () => {
    const queue = new IntentQueue();
    queue.setDoorTarget('doorPassenger', 0.5);
    queue.spinWheel('wheelRearLeft', -12.5);
    queue.selectPart('body');

    const drained = collect(queue);

    expect(drained[0]).toMatchObject({
      type: 'SET_DOOR_TARGET',
      door: 'doorPassenger',
      target: 0.5,
    });
    expect(drained[1]).toMatchObject({
      type: 'SPIN_WHEEL',
      wheel: 'wheelRearLeft',
      angularVelocity: -12.5,
    });
    expect(drained[2]).toMatchObject({ type: 'SELECT_PART', part: 'body' });
  });

  it('overwrites every field when an object is reused', () => {
    /* The hazard of pooling: a stale field from a previous use leaking into a new intent. */
    const queue = new IntentQueue();
    queue.setDoorTarget('doorDriver', 1);
    collect(queue);

    queue.setDoorTarget('doorPassenger', 0.25);
    const [reused] = collect(queue);

    expect(reused).toMatchObject({ type: 'SET_DOOR_TARGET', door: 'doorPassenger', target: 0.25 });
  });

  it('copies grab vectors rather than aliasing the caller’s scratch', () => {
    /* Systems reuse scratch vectors every frame. If the queue stored the reference, the queued
       value would change underneath the consumer before it was read. */
    const queue = new IntentQueue();
    const scratch = { x: 1, y: 2, z: 3 };
    const rotation = { x: 0, y: 0, z: 0, w: 1 };

    queue.grabUpdate(scratch, rotation);
    scratch.x = 999;

    const [intent] = collect(queue);
    expect(intent).toMatchObject({ type: 'GRAB_UPDATE' });
    if (intent?.type === 'GRAB_UPDATE') {
      expect(intent.deltaWorld.x).toBe(1);
    }
  });

  it('preserves emission order', () => {
    const queue = new IntentQueue();
    queue.spawnVehicle();
    queue.startEngine();
    queue.closeAllDoors();

    expect(collect(queue).map((intent) => intent.type)).toEqual([
      'SPAWN_VEHICLE',
      'START_ENGINE',
      'CLOSE_ALL_DOORS',
    ]);
  });

  it('empties after draining', () => {
    const queue = new IntentQueue();
    queue.spawnVehicle();
    expect(queue.size).toBe(1);
    queue.drain(() => undefined);
    expect(queue.size).toBe(0);
  });
});

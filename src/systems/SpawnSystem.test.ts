import { Object3D } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SPAWN_DURATION_MS } from '../animations/spawnTimeline';
import { SpawnSystem } from './SpawnSystem';
import type { VehicleRuntime } from './VehicleRuntime';
import { createIntentDispatcher, type IntentTargets } from './IntentDispatcher';
import { createVehicleNodes } from './vehicleNodes';

function harness() {
  const uMaterialize = { value: 0 };
  const rig = {
    root: new Object3D(),
    uniforms: { uMaterialize, uHoloRootInverse: { value: new Object3D().matrix } },
  };
  const spawn = new SpawnSystem({ rig } as unknown as VehicleRuntime, createVehicleNodes());
  const run = (ms: number) => {
    for (let t = 0; t < ms; t += 16) {
      vi.advanceTimersByTime(16);
      spawn.update(0.016, 0);
    }
  };
  return { spawn, run, solid: () => uMaterialize.value };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('putting the car away', () => {
  it('dissolves it, and an open palm brings it back', () => {
    const { spawn, run, solid } = harness();
    spawn.begin();
    run(SPAWN_DURATION_MS + 50);
    expect(spawn.complete).toBe(true);
    expect(solid()).toBeCloseTo(1);

    spawn.dismiss();
    expect(spawn.spawned).toBe(false);
    run(300);
    expect(solid()).toBeGreaterThan(0.2);
    expect(solid()).toBeLessThan(0.9);
    run(2000);
    expect(solid()).toBe(0);

    spawn.begin();
    run(SPAWN_DURATION_MS + 50);
    expect(spawn.complete).toBe(true);
  });

  it('is not undone by the fist opening again', () => {
    const { spawn, run } = harness();
    spawn.begin();
    run(SPAWN_DURATION_MS + 50);
    spawn.dismiss();
    run(900);
    spawn.begin();
    expect(spawn.spawned).toBe(false);
  });
});

describe('intents while the car is held', () => {
  it('are ignored, so a loose pinch cannot put the car away', () => {
    const dismiss = vi.fn();
    const anchor = { grabbing: true };
    const dispatch = createIntentDispatcher({
      anchor,
      spawn: { spawned: true, complete: true, dismiss },
      engine: { stop: vi.fn() },
      panels: { closeAll: vi.fn() },
      selection: { clear: vi.fn() },
    } as unknown as IntentTargets);
    dispatch({ type: 'DISMISS_VEHICLE' });
    expect(dismiss).not.toHaveBeenCalled();
    anchor.grabbing = false;
    dispatch({ type: 'DISMISS_VEHICLE' });
    expect(dismiss).toHaveBeenCalledOnce();
  });
});

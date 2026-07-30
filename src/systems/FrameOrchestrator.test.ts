import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../state/store';
import type { FrameSystem, FrameSystemId } from '../types/system';
import { createPerfProbe } from '../utils/perf';
import { FRAME_ORDER, FrameOrchestrator } from './FrameOrchestrator';

function makeSystem(id: FrameSystemId, onUpdate?: (delta: number) => void): FrameSystem {
  return {
    id,
    update: (delta) => {
      onUpdate?.(delta);
    },
  };
}

function makeOrchestrator(): FrameOrchestrator {
  const orchestrator = new FrameOrchestrator(createPerfProbe(false));
  orchestrator.start();
  return orchestrator;
}

describe('FrameOrchestrator', () => {
  beforeEach(() => {
    useAppStore.getState().clearAllFaults();
  });

  it('runs systems in FRAME_ORDER regardless of registration order', () => {
    const calls: FrameSystemId[] = [];
    const orchestrator = makeOrchestrator();

    /* Registered deliberately backwards. R3F would run these in mount order; the whole point of
       ADR-4 is that the declared order wins instead. */
    orchestrator.register(makeSystem('telemetry', () => calls.push('telemetry')));
    orchestrator.register(makeSystem('doors', () => calls.push('doors')));
    orchestrator.register(makeSystem('perception', () => calls.push('perception')));
    orchestrator.register(makeSystem('renderStats', () => calls.push('renderStats')));

    orchestrator.tick(0.016, 0);

    expect(calls).toEqual(['renderStats', 'perception', 'doors', 'telemetry']);
    expect(calls.map((id) => FRAME_ORDER.indexOf(id))).toEqual(
      [...calls.map((id) => FRAME_ORDER.indexOf(id))].sort((a, b) => a - b),
    );
  });

  it('rejects a system missing from FRAME_ORDER', () => {
    const orchestrator = makeOrchestrator();
    expect(() => {
      orchestrator.register(makeSystem('nonexistent' as FrameSystemId));
    }).toThrow(/not present in FRAME_ORDER/);
  });

  it('rejects duplicate registration', () => {
    const orchestrator = makeOrchestrator();
    orchestrator.register(makeSystem('doors'));
    expect(() => {
      orchestrator.register(makeSystem('doors'));
    }).toThrow(/already registered/);
  });

  it('stops running a system after unregister', () => {
    const update = vi.fn();
    const orchestrator = makeOrchestrator();
    const unregister = orchestrator.register(makeSystem('doors', update));

    orchestrator.tick(0.016, 0);
    unregister();
    orchestrator.tick(0.016, 16);

    expect(update).toHaveBeenCalledTimes(1);
  });

  it('clamps long deltas so a stall cannot corrupt integrator state', () => {
    const deltas: number[] = [];
    const orchestrator = makeOrchestrator();
    orchestrator.register(makeSystem('wheels', (delta) => deltas.push(delta)));

    /* A backgrounded tab, a breakpoint or a long GC produces a delta of seconds. Fed to a spring
       or a velocity integrator that becomes an explosion — a door through its limit, a wheel at
       an absurd speed. */
    orchestrator.tick(4.2, 0);
    orchestrator.tick(0.016, 4200);

    expect(deltas[0]).toBeCloseTo(1 / 15, 5);
    expect(deltas[1]).toBeCloseTo(0.016, 5);
  });

  it('disables a throwing system instead of letting it throw every frame', () => {
    const healthy = vi.fn();
    const orchestrator = makeOrchestrator();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    orchestrator.register(
      makeSystem('doors', () => {
        throw new Error('door controller exploded');
      }),
    );
    orchestrator.register(makeSystem('wheels', healthy));

    orchestrator.tick(0.016, 0);
    orchestrator.tick(0.016, 16);
    orchestrator.tick(0.016, 32);

    /* The healthy system keeps running: one failure degrades the experience, it does not end it. */
    expect(healthy).toHaveBeenCalledTimes(3);
    /* And the failure is reported once, not sixty times a second. */
    expect(consoleError).toHaveBeenCalledTimes(1);

    const faults = useAppStore.getState().faults;
    expect(faults).toHaveLength(1);
    expect(faults[0]?.code).toBe('SYSTEM_DISABLED');
    expect(faults[0]?.severity).toBe('degraded');

    consoleError.mockRestore();
  });

  it('does not advance while stopped', () => {
    const update = vi.fn();
    const orchestrator = makeOrchestrator();
    orchestrator.register(makeSystem('camera', update));

    orchestrator.stop();
    orchestrator.tick(0.016, 0);
    expect(update).not.toHaveBeenCalled();

    /* Context restore resumes the loop where it left off (FR-ERR-4). */
    orchestrator.start();
    orchestrator.tick(0.016, 16);
    expect(update).toHaveBeenCalledOnce();
  });

  it('accumulates elapsed time from clamped deltas', () => {
    const orchestrator = makeOrchestrator();
    orchestrator.tick(0.1, 0);
    orchestrator.tick(0.1, 100);

    expect(orchestrator.frameCount).toBe(2);
    expect(orchestrator.elapsed).toBeCloseTo(2 / 15, 5);
  });
});

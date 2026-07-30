import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QUALITY_HYSTERESIS } from '../config/quality.config';
import { useAppStore } from '../state/store';
import type { FrameSystem } from '../types/system';
import type { PerfProbe, PerfSnapshot } from '../utils/perf';
import { QualityController } from './QualityController';

/**
 * NFR-PRF-8 requires the controller to demote under load and to **never oscillate**. Verifying
 * that by hand would mean a five-minute soak per case, which is exactly the kind of check that
 * silently stops being run. Driving a synthetic clock and a stub probe makes it deterministic
 * and instant.
 */

let now = 0;

function advance(ms: number): void {
  now += ms;
}

function stubProbe(frameP90: number): PerfProbe {
  const snapshot: PerfSnapshot = {
    fps: 1000 / frameP90,
    frameP50: frameP90,
    frameP90,
    frameP99: frameP90,
    spikes: 0,
    sampleCount: 600,
    stageP90: new Float64Array(16),
  };
  return {
    beginFrame: () => undefined,
    endFrame: () => undefined,
    beginStage: () => undefined,
    endStage: () => undefined,
    reset: () => undefined,
    snapshot: () => snapshot,
  };
}

/** Runs the controller for `durationMs`, sampling at 60 Hz as the frame loop would. */
function run(controller: FrameSystem, durationMs: number): void {
  const steps = Math.round(durationMs / 16.6667);
  for (let i = 0; i < steps; i++) {
    advance(16.6667);
    controller.update(0.0167, now / 1000);
  }
}

describe('QualityController', () => {
  beforeEach(() => {
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    useAppStore.setState({ tier: 'balanced', userOverride: false, demotions: 0 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ignores the startup window so load-time stalls do not demote immediately', () => {
    const controller = new QualityController(stubProbe(40));

    /* Startup is dominated by shader compilation and asset decode. Judging steady-state frame
       rate during it would demote every machine on its first seconds. */
    run(controller, QUALITY_HYSTERESIS.demoteSustainedMs - 200);

    expect(useAppStore.getState().tier).toBe('balanced');
  });

  it('demotes only after the breach is sustained', () => {
    const controller = new QualityController(stubProbe(24));

    run(controller, QUALITY_HYSTERESIS.demoteSustainedMs);
    expect(useAppStore.getState().tier).toBe('balanced');

    run(controller, QUALITY_HYSTERESIS.demoteSustainedMs + 200);
    expect(useAppStore.getState().tier).toBe('performance');
    expect(useAppStore.getState().demotions).toBe(1);
  });

  it('does not demote inside the dead band between thresholds', () => {
    /* Between promoteBelowMs and demoteAboveMs neither timer may accumulate — otherwise a
       machine sitting at 15 ms would eventually trip one of them. */
    const controller = new QualityController(stubProbe(15));

    run(controller, 30_000);

    expect(useAppStore.getState().tier).toBe('balanced');
    expect(useAppStore.getState().demotions).toBe(0);
  });

  it('promotes only after far more sustained evidence than demotion requires', () => {
    useAppStore.setState({ tier: 'performance' });
    const controller = new QualityController(stubProbe(8));

    run(controller, QUALITY_HYSTERESIS.demoteSustainedMs + 1000);
    /* Long enough to have demoted, nowhere near long enough to promote. */
    expect(useAppStore.getState().tier).toBe('performance');

    run(controller, QUALITY_HYSTERESIS.promoteSustainedMs);
    expect(useAppStore.getState().tier).toBe('balanced');
  });

  it('never oscillates: the sticky floor forces a fixed point', () => {
    /* The pathological case — a machine sitting exactly where demotion and promotion could
       alternate forever. The controller must reach a stable tier and stay there. */
    const controller = new QualityController(stubProbe(24));
    run(controller, 40_000);

    const afterLoad = useAppStore.getState();
    expect(afterLoad.tier).toBe('performance');
    expect(afterLoad.demotions).toBeLessThanOrEqual(
      QUALITY_HYSTERESIS.stickyFloorAfterDemotions + 1,
    );

    /* Now the load disappears entirely. With two demotions banked, promotion stays disabled for
       the session rather than starting the cycle again. */
    useAppStore.setState({ demotions: QUALITY_HYSTERESIS.stickyFloorAfterDemotions });
    const recovered = new QualityController(stubProbe(6));
    run(recovered, 60_000);

    expect(useAppStore.getState().tier).toBe('performance');
  });

  it('respects a user override absolutely', () => {
    useAppStore.getState().setTier('high', 'user');
    const controller = new QualityController(stubProbe(45));

    run(controller, 60_000);

    /* The user's explicit choice outranks the heuristic. Silently overriding it would be worse
       than a few dropped frames. */
    expect(useAppStore.getState().tier).toBe('high');
    expect(useAppStore.getState().userOverride).toBe(true);
  });

  it('waits for samples before judging anything', () => {
    const empty: PerfProbe = {
      ...stubProbe(40),
      snapshot: () => ({
        fps: 0,
        frameP50: 0,
        frameP90: 0,
        frameP99: 0,
        spikes: 0,
        sampleCount: 0,
        stageP90: new Float64Array(16),
      }),
    };
    const controller = new QualityController(empty);

    run(controller, 30_000);

    expect(useAppStore.getState().tier).toBe('balanced');
  });
});

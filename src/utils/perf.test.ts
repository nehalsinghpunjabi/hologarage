import { describe, expect, it } from 'vitest';
import { PERF_SAMPLING } from '../config/performance.config';
import { createPerfProbe, PerfStage } from './perf';

/** Records `count` frames of exactly `frameMs`, advancing a synthetic clock. */
function recordFrames(
  probe: ReturnType<typeof createPerfProbe>,
  frameMs: number,
  count: number,
  startAt = 0,
): number {
  let now = startAt;
  for (let i = 0; i < count; i++) {
    probe.beginFrame(now);
    now += frameMs;
    probe.endFrame(now);
  }
  return now;
}

describe('PerfProbe', () => {
  it('reports percentiles and derived FPS', () => {
    const probe = createPerfProbe(true);
    /* 200 frames at 16 ms is 3.2 s of simulated time, crossing the recompute interval
       several times. */
    recordFrames(probe, 16, 200);

    const snapshot = probe.snapshot();
    expect(snapshot.frameP50).toBeCloseTo(16, 5);
    expect(snapshot.fps).toBeCloseTo(1000 / 16, 3);
  });

  it('publishes a snapshot no more than one recompute interval stale', () => {
    const probe = createPerfProbe(true);

    /* Percentiles are recomputed at most once per second rather than every frame — sorting the
       ring 60 times a second would cost more than most of what it measures. The snapshot
       therefore reflects the last recompute, not the last frame, and `sampleCount` lags by up
       to one interval's worth of frames. That is a deliberate property, not an inaccuracy: a
       1 Hz readout is also steadier to read. */
    recordFrames(probe, 16, 200);
    const sampled = probe.snapshot().sampleCount;

    const framesPerInterval = Math.ceil(PERF_SAMPLING.recomputeIntervalMs / 16);
    expect(sampled).toBeGreaterThan(0);
    expect(sampled).toBeLessThanOrEqual(200);
    expect(200 - sampled).toBeLessThanOrEqual(framesPerInterval);
  });

  it('separates p90 from p50 so spikes are not hidden by the average', () => {
    const probe = createPerfProbe(true);

    /* A system alternating 8 ms and 26 ms averages 17 ms and looks healthy while stuttering
       visibly. This is exactly why the budgets are stated as percentiles. */
    let now = 0;
    for (let i = 0; i < 200; i++) {
      const frameMs = i % 5 === 0 ? 26 : 8;
      probe.beginFrame(now);
      now += frameMs;
      probe.endFrame(now);
    }

    const snapshot = probe.snapshot();
    expect(snapshot.frameP50).toBeCloseTo(8, 5);
    expect(snapshot.frameP90).toBeGreaterThan(20);
  });

  it('counts frames over the spike threshold', () => {
    const probe = createPerfProbe(true);

    let now = 0;
    for (let i = 0; i < 120; i++) {
      const frameMs = i % 40 === 0 ? 80 : 10;
      probe.beginFrame(now);
      now += frameMs;
      probe.endFrame(now);
    }

    /* A frame's duration is the interval to the *next* frame's start, so the last spike is not
       recorded until the following frame begins — and the count is only published on the next
       1 Hz recompute after that. This tail of ordinary frames forces both to happen, which is
       what makes the assertion deterministic rather than dependent on where the recompute
       boundary happened to fall. */
    recordFrames(probe, 10, 120, now);

    expect(probe.snapshot().spikes).toBe(3);
  });

  it('attributes time to individual stages', () => {
    const probe = createPerfProbe(true);

    let now = 0;
    for (let i = 0; i < 200; i++) {
      probe.beginFrame(now);

      probe.beginStage(PerfStage.Gestures, now);
      now += 2;
      probe.endStage(PerfStage.Gestures, now);

      probe.beginStage(PerfStage.Render, now);
      now += 7;
      probe.endStage(PerfStage.Render, now);

      probe.endFrame(now);
    }

    const { stageP90 } = probe.snapshot();
    expect(stageP90[PerfStage.Gestures]).toBeCloseTo(2, 5);
    expect(stageP90[PerfStage.Render]).toBeCloseTo(7, 5);
    expect(stageP90[PerfStage.Doors]).toBe(0);
  });

  it('accumulates a stage entered more than once in a frame', () => {
    const probe = createPerfProbe(true);

    /* 3 ms per frame, so this needs enough frames to exceed the recompute interval before the
       snapshot carries anything. */
    let now = 0;
    for (let i = 0; i < 500; i++) {
      probe.beginFrame(now);
      for (let call = 0; call < 3; call++) {
        probe.beginStage(PerfStage.Systems, now);
        now += 1;
        probe.endStage(PerfStage.Systems, now);
      }
      probe.endFrame(now);
    }

    expect(probe.snapshot().stageP90[PerfStage.Systems]).toBeCloseTo(3, 5);
  });

  it('retains only the most recent ring capacity of samples', () => {
    const probe = createPerfProbe(true);
    const overflow = PERF_SAMPLING.ringCapacity + 500;
    recordFrames(probe, 12, overflow);

    expect(probe.snapshot().sampleCount).toBe(PERF_SAMPLING.ringCapacity);
  });

  it('clears history on reset', () => {
    const probe = createPerfProbe(true);
    recordFrames(probe, 33, 200);
    expect(probe.snapshot().frameP50).toBeGreaterThan(0);

    probe.reset();

    const snapshot = probe.snapshot();
    expect(snapshot.sampleCount).toBe(0);
    expect(snapshot.frameP50).toBe(0);
    expect(snapshot.spikes).toBe(0);
  });

  it('records nothing when disabled', () => {
    const probe = createPerfProbe(false);
    recordFrames(probe, 16, 200);

    const snapshot = probe.snapshot();
    expect(snapshot.sampleCount).toBe(0);
    expect(snapshot.fps).toBe(0);
  });
});

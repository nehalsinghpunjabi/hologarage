import { FRAME_SPIKE_MS, PERF_SAMPLING } from '../config/performance.config';
import type { Hertz, Milliseconds } from '../types/units';

/**
 * Frame instrumentation (T-4.9, PERFORMANCE_BUDGET.md §16.1).
 *
 * This exists in Milestone 4 rather than Milestone 15 deliberately: a budget introduced after
 * the code exists is a report card, whereas one introduced before it is a constraint. Every
 * later milestone is written with this probe already reporting.
 *
 * Design constraints:
 *   - Zero allocation while recording (NFR-PRF-2). All storage is pre-allocated typed arrays;
 *     the returned snapshot is a single object mutated in place.
 *   - Percentiles are recomputed once per second, not per frame. Sorting 1024 samples every
 *     frame would cost more than most of what it measures.
 *   - Percentiles, never means. A system alternating 8 ms and 26 ms averages 17 ms and looks
 *     healthy while stuttering visibly.
 */

/**
 * Stages in the fixed per-frame execution order (ARCHITECTURE.md §6.2). Numeric so that
 * bracketing is an array index rather than a string hash on every call.
 */
export const PerfStage = {
  Perception: 0,
  Gestures: 1,
  Selection: 2,
  Intent: 3,
  Systems: 4,
  Spawn: 5,
  Doors: 6,
  Wheels: 7,
  Engine: 8,
  Manipulation: 9,
  Mixer: 10,
  Audio: 11,
  Quality: 12,
  Telemetry: 13,
  Render: 14,
  Post: 15,
} as const;

export type PerfStageId = (typeof PerfStage)[keyof typeof PerfStage];

export const PERF_STAGE_NAMES: readonly string[] = [
  'perception',
  'gestures',
  'selection',
  'intent',
  'systems',
  'spawn',
  'doors',
  'wheels',
  'engine',
  'manipulation',
  'mixer',
  'audio',
  'quality',
  'telemetry',
  'render',
  'post',
];

const STAGE_COUNT = PERF_STAGE_NAMES.length;

/** Per-stage history is shorter than the frame history; stage timings are far less variable. */
const STAGE_RING_CAPACITY = 256;

export interface PerfSnapshot {
  readonly fps: Hertz;
  readonly frameP50: Milliseconds;
  readonly frameP90: Milliseconds;
  readonly frameP99: Milliseconds;
  /** Frames exceeding FRAME_SPIKE_MS since the last reset — visible hitches (B-1). */
  readonly spikes: number;
  readonly sampleCount: number;
  /** p90 per stage, indexed by `PerfStage`. */
  readonly stageP90: Readonly<Float64Array>;
}

export interface PerfProbe {
  beginFrame(now: Milliseconds): void;
  endFrame(now: Milliseconds): void;
  beginStage(stage: PerfStageId, now: Milliseconds): void;
  endStage(stage: PerfStageId, now: Milliseconds): void;
  /** Returns a live object mutated in place. Callers must not retain it across frames. */
  snapshot(): PerfSnapshot;
  reset(): void;
}

/**
 * Percentile of the first `count` entries of `scratch`, which this sorts in place.
 *
 * Nearest-rank rather than interpolated: with a ring of at most 1024 samples the difference is
 * below measurement noise, and an integer index cannot produce a value that never occurred.
 */
function percentileInPlace(scratch: Float64Array, count: number, fraction: number): number {
  if (count === 0) return 0;
  const view = scratch.subarray(0, count);
  view.sort();
  const index = Math.min(count - 1, Math.max(0, Math.round(fraction * (count - 1))));
  return view[index]!;
}

class RecordingPerfProbe implements PerfProbe {
  readonly #frames = new Float64Array(PERF_SAMPLING.ringCapacity);
  readonly #frameScratch = new Float64Array(PERF_SAMPLING.ringCapacity);
  #frameWrite = 0;
  #frameCount = 0;

  readonly #stages = new Float64Array(STAGE_COUNT * STAGE_RING_CAPACITY);
  readonly #stageScratch = new Float64Array(STAGE_RING_CAPACITY);
  readonly #stageStart = new Float64Array(STAGE_COUNT);
  readonly #stageAccum = new Float64Array(STAGE_COUNT);
  #stageWrite = 0;
  #stageCount = 0;

  readonly #stageP90 = new Float64Array(STAGE_COUNT);

  /** Start of the previous frame. -1 until the first frame establishes a baseline. */
  #lastFrameStart = -1;
  #spikes = 0;
  #lastRecompute = 0;

  /* Mutated in place and handed out; never reallocated. */
  readonly #snapshot: { -readonly [K in keyof PerfSnapshot]: PerfSnapshot[K] } = {
    fps: 0,
    frameP50: 0,
    frameP90: 0,
    frameP99: 0,
    spikes: 0,
    sampleCount: 0,
    stageP90: this.#stageP90,
  };

  /**
   * Frame time is the interval between successive frame starts, **not** the span from
   * `beginFrame` to `endFrame`.
   *
   * This distinction is the whole budget. The orchestrator runs at `useFrame` priority 0 and the
   * effect composer renders afterwards at priority 1, so everything between `endFrame` and the
   * next `beginFrame` — the entire scene render, all post-processing, and the wait for vsync —
   * falls outside the bracket. Measuring the bracket reported 0.2 ms frames and 5000 FPS on a
   * scene that was demonstrably doing real work: it was timing the application logic and calling
   * it the frame.
   *
   * The interval captures the whole cycle and matches what a user perceives.
   */
  beginFrame(now: Milliseconds): void {
    if (this.#lastFrameStart >= 0) {
      const interval = now - this.#lastFrameStart;
      this.#frames[this.#frameWrite] = interval;
      this.#frameWrite = (this.#frameWrite + 1) % PERF_SAMPLING.ringCapacity;
      if (this.#frameCount < PERF_SAMPLING.ringCapacity) this.#frameCount++;
      if (interval > FRAME_SPIKE_MS) this.#spikes++;
    }
    this.#lastFrameStart = now;
    this.#stageAccum.fill(0);
  }

  /** Closes per-stage accumulation for the frame and refreshes percentiles on schedule. */
  endFrame(now: Milliseconds): void {
    for (let stage = 0; stage < STAGE_COUNT; stage++) {
      this.#stages[stage * STAGE_RING_CAPACITY + this.#stageWrite] = this.#stageAccum[stage]!;
    }
    this.#stageWrite = (this.#stageWrite + 1) % STAGE_RING_CAPACITY;
    if (this.#stageCount < STAGE_RING_CAPACITY) this.#stageCount++;

    if (now - this.#lastRecompute >= PERF_SAMPLING.recomputeIntervalMs) {
      this.#recompute();
      this.#lastRecompute = now;
    }
  }

  beginStage(stage: PerfStageId, now: Milliseconds): void {
    this.#stageStart[stage] = now;
  }

  endStage(stage: PerfStageId, now: Milliseconds): void {
    this.#stageAccum[stage] = this.#stageAccum[stage]! + (now - this.#stageStart[stage]!);
  }

  snapshot(): PerfSnapshot {
    return this.#snapshot;
  }

  reset(): void {
    this.#frameWrite = 0;
    this.#frameCount = 0;
    this.#stageWrite = 0;
    this.#stageCount = 0;
    this.#spikes = 0;
    this.#lastFrameStart = -1;
    this.#frames.fill(0);
    this.#stages.fill(0);
    this.#stageP90.fill(0);
    this.#recompute();
  }

  /** Runs at most once per second, so the transient views it creates are not a hot-path cost. */
  #recompute(): void {
    this.#frameScratch.set(this.#frames.subarray(0, this.#frameCount));
    const p50 = percentileInPlace(this.#frameScratch, this.#frameCount, 0.5);

    this.#frameScratch.set(this.#frames.subarray(0, this.#frameCount));
    const p90 = percentileInPlace(this.#frameScratch, this.#frameCount, 0.9);

    this.#frameScratch.set(this.#frames.subarray(0, this.#frameCount));
    const p99 = percentileInPlace(this.#frameScratch, this.#frameCount, 0.99);

    for (let stage = 0; stage < STAGE_COUNT; stage++) {
      const base = stage * STAGE_RING_CAPACITY;
      this.#stageScratch.set(this.#stages.subarray(base, base + this.#stageCount));
      this.#stageP90[stage] = percentileInPlace(this.#stageScratch, this.#stageCount, 0.9);
    }

    this.#snapshot.frameP50 = p50;
    this.#snapshot.frameP90 = p90;
    this.#snapshot.frameP99 = p99;
    this.#snapshot.fps = p50 > 0 ? 1000 / p50 : 0;
    this.#snapshot.spikes = this.#spikes;
    this.#snapshot.sampleCount = this.#frameCount;
  }
}

const EMPTY_STAGES = new Float64Array(STAGE_COUNT);

const EMPTY_SNAPSHOT: PerfSnapshot = Object.freeze({
  fps: 0,
  frameP50: 0,
  frameP90: 0,
  frameP99: 0,
  spikes: 0,
  sampleCount: 0,
  stageP90: EMPTY_STAGES,
});

/**
 * No-op probe used in production builds.
 *
 * Call sites in the frame loop guard with `if (__PERF_ENABLED__)`, which the minifier folds to
 * `false` and eliminates entirely — that is what makes the "zero cost when compiled out"
 * requirement literal rather than approximate. This implementation covers the paths that are
 * not worth guarding individually.
 */
/* eslint-disable @typescript-eslint/no-empty-function -- the empty bodies are the implementation:
   this class exists so that any call site not worth guarding with `if (__PERF_ENABLED__)` still
   costs nothing beyond a monomorphic call the JIT can inline away. */
class NoopPerfProbe implements PerfProbe {
  beginFrame(): void {}
  endFrame(): void {}
  beginStage(): void {}
  endStage(): void {}
  reset(): void {}
  snapshot(): PerfSnapshot {
    return EMPTY_SNAPSHOT;
  }
}
/* eslint-enable @typescript-eslint/no-empty-function */

export function createPerfProbe(enabled: boolean = __PERF_ENABLED__): PerfProbe {
  return enabled ? new RecordingPerfProbe() : new NoopPerfProbe();
}

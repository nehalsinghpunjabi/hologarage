/**
 * Performance budgets from PERFORMANCE_BUDGET.md, expressed as data.
 *
 * This module is deliberately dependency-free: it is imported both by application code and by
 * the build-time bundle-budget plugin (`build/bundleBudget.ts`), which runs under a Node
 * tsconfig with no DOM lib. Adding an import here would couple the build to the app.
 *
 * All times are milliseconds, all sizes are bytes, unless a name says otherwise.
 */

/** A three-level threshold. `target` is the design goal; `failure` blocks a milestone gate. */
export interface Budget {
  readonly target: number;
  readonly warning: number;
  readonly failure: number;
}

/** B-1 — frame time (p90). The governing budget; every timing budget below subdivides it. */
export const FRAME_TIME_BUDGET: Budget = {
  target: 16.6,
  warning: 18.0,
  failure: 22.0,
};

/** B-1 spike detection: a single frame this long is a visible hitch. */
export const FRAME_SPIKE_MS = 50;

/** Spec §8.2 stage allocation. These must sum to at most FRAME_TIME_BUDGET.target. */
export const STAGE_BUDGETS = {
  sceneRender: 8.0,
  postProcessing: 4.0,
  gesturePipeline: 2.0,
  applicationLogic: 1.0,
} as const;

/** Reserve left unallocated so the sum of STAGE_BUDGETS does not consume the whole frame. */
export const FRAME_HEADROOM_MS = 1.6;

/** B-2 / B-3 — render-side budgets. */
export const RENDER_BUDGET: Budget = { target: 8.0, warning: 9.5, failure: 12.0 };
export const POST_BUDGET: Budget = { target: 4.0, warning: 5.0, failure: 6.5 };

/** B-4 — hand inference, measured on the worker thread. Failure is the 30 Hz sample period. */
export const INFERENCE_BUDGET: Budget = { target: 20, warning: 26, failure: 33 };

/** B-5 — total main-thread input cost per frame. */
export const INPUT_BUDGET: Budget = { target: 2.0, warning: 2.5, failure: 3.5 };

/** B-6 / B-7 / B-8 — load timing, in milliseconds. */
export const LOAD_BUDGETS = {
  firstFrame: { target: 1200, warning: 1800, failure: 2500 } satisfies Budget,
  readyCold: { target: 4000, warning: 5000, failure: 6500 } satisfies Budget,
  readyWarm: { target: 2000, warning: 2800, failure: 4000 } satisfies Budget,
  vehicleReady: { target: 3000, warning: 4500, failure: 6000 } satisfies Budget,
} as const;

/** B-9 / B-10 — draw calls and rendered triangles per frame. */
export const DRAW_CALL_BUDGET: Budget = { target: 120, warning: 150, failure: 200 };
export const TRIANGLE_BUDGET: Budget = {
  target: 1_000_000,
  warning: 1_500_000,
  failure: 2_500_000,
};

/** B-11 — texture memory, bytes. */
export const TEXTURE_MEMORY_BUDGET: Budget = {
  target: 256 * 1024 * 1024,
  warning: 384 * 1024 * 1024,
  failure: 512 * 1024 * 1024,
};

/** B-12 — steady-state JS heap, bytes. */
export const HEAP_BUDGET: Budget = {
  target: 250 * 1024 * 1024,
  warning: 350 * 1024 * 1024,
  failure: 500 * 1024 * 1024,
};

/** B-13 — heap growth, bytes per minute. Detects leaks over a long session. */
export const HEAP_GROWTH_BUDGET: Budget = {
  target: 1024 * 1024,
  warning: 3 * 1024 * 1024,
  failure: 10 * 1024 * 1024,
};

/** B-15 — GC pause, inferred from long tasks correlated with heap drops. */
export const GC_PAUSE_BUDGET: Budget = { target: 2, warning: 5, failure: 16 };

/** B-16 — particle counts per quality tier. Enforced structurally, not by measurement. */
export const PARTICLE_BUDGET = {
  ambient: { performance: 800, balanced: 2000, high: 4000 },
  spawn: { performance: 3200, balanced: 8000, high: 16_000 },
} as const;

/** B-17 — animation CPU per frame, plus the structural limits that keep it there. */
export const ANIMATION_BUDGET: Budget = { target: 0.5, warning: 1.0, failure: 2.0 };
export const ANIMATION_LIMITS = {
  maxMixers: 1,
  maxMixerActions: 8,
  maxTimelines: 3,
  maxSpringChannels: 48,
} as const;

/** B-18 — bundle sizes after gzip, bytes. Asserted at build time. */
export const BUNDLE_BUDGETS = {
  entry: {
    target: 300 * 1024,
    warning: 450 * 1024,
    failure: 700 * 1024,
  } satisfies Budget,
  tracking: {
    target: 250 * 1024,
    warning: 320 * 1024,
    failure: 450 * 1024,
  } satisfies Budget,
  vehicle: {
    target: 150 * 1024,
    warning: 200 * 1024,
    failure: 300 * 1024,
  } satisfies Budget,
} as const;

/** PerfProbe sampling. 1024 frames is ~17 s at 60 FPS — enough for a stable p99. */
export const PERF_SAMPLING = {
  ringCapacity: 1024,
  /** Percentiles are recomputed at this interval, not every frame. */
  recomputeIntervalMs: 1000,
  /** Rolling window used for quality-tier decisions. */
  qualityWindowMs: 10_000,
} as const;

/** Classify a measured value against a budget. */
export type BudgetStatus = 'ok' | 'warning' | 'failure';

export function classify(value: number, budget: Budget): BudgetStatus {
  if (value > budget.failure) return 'failure';
  if (value > budget.warning) return 'warning';
  return 'ok';
}

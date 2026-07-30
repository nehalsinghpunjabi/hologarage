import { Vector2, type WebGLRenderer } from 'three';
import {
  DRAW_CALL_BUDGET,
  FRAME_TIME_BUDGET,
  RENDER_BUDGET,
  TRIANGLE_BUDGET,
  classify,
  type Budget,
  type BudgetStatus,
} from '../config/performance.config';
import { QUALITY_SETTINGS } from '../config/quality.config';
import { useAppStore } from '../state/store';
import {
  MetricOrder,
  formatCount,
  formatMs,
  type Metric,
  type MetricProvider,
  type MetricStatus,
} from '../utils/metrics';
import { PerfStage, type PerfProbe } from '../utils/perf';
import type { RenderStatsSystem } from './RenderStatsSystem';

/** Reused by the resolution readout — `getSize` writes into the vector it is given. */
const TEMP_SIZE = new Vector2();

/** Stages that constitute the B-17 animation budget once those systems exist. */
const ANIMATION_STAGES = [
  PerfStage.Spawn,
  PerfStage.Doors,
  PerfStage.Wheels,
  PerfStage.Engine,
  PerfStage.Manipulation,
  PerfStage.Mixer,
] as const;

/**
 * Metric providers for the render and quality subsystems.
 *
 * These exist as *providers* rather than as fields the overlay reads, so that Milestone 6 can
 * add tracking latency and Milestone 7 gesture confidence by registering their own — without
 * editing the overlay, and without the overlay needing an import path into layers it must not
 * depend on.
 */

function statusOf(value: number, budget: Budget): MetricStatus {
  const status: BudgetStatus = classify(value, budget);
  return status;
}

function budgetDetail(budget: Budget, unit: string): string {
  return `target ${budget.target}${unit} · fail ${budget.failure}${unit}`;
}

export function createRenderMetricProvider(
  perf: PerfProbe,
  renderStats: RenderStatsSystem,
): MetricProvider {
  return {
    id: 'render',
    label: 'Render',
    order: MetricOrder.Render,
    collect(): Metric[] {
      const snapshot = perf.snapshot();
      const stats = renderStats.stats;

      const metrics: Metric[] = [
        {
          id: 'fps',
          label: 'FPS',
          value: snapshot.fps > 0 ? snapshot.fps.toFixed(1) : '—',
          /* Derived from p50 frame time, so it describes the typical frame rather than an
             average that a few long frames could flatter. */
          status: snapshot.fps === 0 ? 'neutral' : snapshot.fps >= 58 ? 'ok' : 'warning',
          detail: 'from p50 frame time',
        },
        {
          id: 'frame-p50',
          label: 'Frame p50',
          value: formatMs(snapshot.frameP50, 2),
          status: 'neutral',
        },
        {
          id: 'frame-p90',
          label: 'Frame p90',
          value: formatMs(snapshot.frameP90, 2),
          status: statusOf(snapshot.frameP90, FRAME_TIME_BUDGET),
          detail: budgetDetail(FRAME_TIME_BUDGET, ' ms'),
        },
        {
          id: 'frame-p99',
          label: 'Frame p99',
          value: formatMs(snapshot.frameP99, 2),
          status: 'neutral',
        },
        {
          id: 'spikes',
          label: 'Spikes',
          value: formatCount(snapshot.spikes),
          status: snapshot.spikes === 0 ? 'ok' : 'warning',
          detail: 'frames over 50 ms',
        },
        {
          id: 'draw-calls',
          label: 'Draw calls',
          value: formatCount(stats.drawCalls),
          status: statusOf(stats.drawCalls, DRAW_CALL_BUDGET),
          detail: budgetDetail(DRAW_CALL_BUDGET, ''),
        },
        {
          id: 'triangles',
          label: 'Triangles',
          value: formatCount(stats.triangles),
          status: statusOf(stats.triangles, TRIANGLE_BUDGET),
          detail: 'rendered per frame, all passes',
        },
        {
          id: 'points',
          label: 'Points',
          value: formatCount(stats.points),
          status: 'neutral',
        },
        {
          id: 'textures',
          label: 'Textures',
          value: formatCount(stats.textures),
          status: 'neutral',
          detail: `${formatCount(stats.geometries)} geometries · ${formatCount(stats.programs)} programs`,
        },
      ];

      metrics.push(
        stats.gpuTimingAvailable
          ? {
              id: 'gpu-time',
              label: 'GPU time',
              value: stats.gpuMs >= 0 ? formatMs(stats.gpuMs, 2) : 'resolving…',
              status: stats.gpuMs >= 0 ? statusOf(stats.gpuMs, RENDER_BUDGET) : 'neutral',
              detail: budgetDetail(RENDER_BUDGET, ' ms'),
            }
          : {
              id: 'gpu-time',
              label: 'GPU time',
              value: 'unavailable',
              status: 'neutral',
              detail: 'EXT_disjoint_timer_query_webgl2 not exposed',
            },
      );

      return metrics;
    },
  };
}

export function createQualityMetricProvider(renderer: WebGLRenderer): MetricProvider {
  return {
    id: 'quality',
    label: 'Quality',
    order: MetricOrder.Quality,
    collect(): Metric[] {
      const state = useAppStore.getState();
      const settings = QUALITY_SETTINGS[state.tier];
      const size = renderer.getDrawingBufferSize(renderer.getSize(TEMP_SIZE));

      const effects = ['Bloom', 'Vignette', 'ACES tone map'];
      if (settings.depthOfField) effects.unshift('DoF');

      return [
        {
          id: 'tier',
          label: 'Tier',
          value: state.tier,
          status: state.tier === 'performance' ? 'warning' : 'ok',
          detail: state.userOverride ? 'pinned by user' : `${state.demotions} auto-demotions`,
        },
        {
          id: 'resolution',
          label: 'Resolution',
          value: `${Math.round(size.x)} × ${Math.round(size.y)}`,
          status: 'neutral',
          detail: `drawing buffer · DPR cap ${settings.maxPixelRatio}`,
        },
        {
          id: 'pixel-ratio',
          label: 'Pixel ratio',
          value: renderer.getPixelRatio().toFixed(2),
          status: 'neutral',
        },
        {
          id: 'effects',
          label: 'Post FX',
          value: `${effects.length} active`,
          status: 'neutral',
          detail: effects.join(' → '),
        },
        {
          id: 'shadows',
          label: 'Shadow map',
          value: `${settings.shadowMapSize}²`,
          status: 'neutral',
          detail: `reflection ${settings.reflectionResolution}² · bloom ${settings.bloomMipLevels} mips`,
        },
        {
          id: 'particles',
          label: 'Particles',
          value: formatCount(settings.ambientParticles),
          status: 'neutral',
          detail: 'ambient field, GPU-animated',
        },
      ];
    },
  };
}

export function createBudgetMetricProvider(
  perf: PerfProbe,
  renderStats: RenderStatsSystem,
): MetricProvider {
  return {
    id: 'budgets',
    label: 'Budget status',
    order: MetricOrder.Budgets,
    collect(): Metric[] {
      const snapshot = perf.snapshot();
      const stats = renderStats.stats;

      return [
        {
          id: 'b1',
          label: 'B-1 frame',
          value: formatMs(snapshot.frameP90, 1),
          status: statusOf(snapshot.frameP90, FRAME_TIME_BUDGET),
          detail: 'p90 ≤ 16.6 ms',
        },
        {
          id: 'b2',
          label: 'B-2 render',
          value: stats.gpuMs >= 0 ? formatMs(stats.gpuMs, 1) : 'n/a',
          status: stats.gpuMs >= 0 ? statusOf(stats.gpuMs, RENDER_BUDGET) : 'neutral',
          detail: 'GPU frame time ≤ 8 ms',
        },
        {
          id: 'b3',
          label: 'B-3 post',
          value: 'not isolated',
          status: 'neutral',
          /* Effects share render targets, so their costs are not additive and cannot be split
             by simple bracketing. Measured per-effect against a no-post baseline in M15. */
          detail: 'per-effect measurement lands in M15',
        },
        {
          id: 'b9',
          label: 'B-9 draw calls',
          value: formatCount(stats.drawCalls),
          status: statusOf(stats.drawCalls, DRAW_CALL_BUDGET),
          detail: '≤ 120',
        },
        {
          id: 'b10',
          label: 'B-10 triangles',
          value: formatCount(stats.triangles),
          status: statusOf(stats.triangles, TRIANGLE_BUDGET),
          detail: '≤ 1.0M',
        },
        {
          id: 'b11',
          label: 'B-11 texture memory',
          value: 'not instrumented',
          status: 'neutral',
          /* `renderer.info.memory.textures` is a count, not bytes. Byte accounting needs a
             per-upload accountant, which only becomes meaningful once real textures exist. */
          detail: `${formatCount(stats.textures)} textures · byte accounting lands in M8`,
        },
        {
          id: 'b17',
          label: 'B-17 animation',
          value: formatMs(
            ANIMATION_STAGES.reduce((total, stage) => total + (snapshot.stageP90[stage] ?? 0), 0),
            2,
          ),
          status: 'neutral',
          detail: 'sum of animation stages · no animated systems until M9',
        },
      ];
    },
  };
}

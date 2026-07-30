import type { WebGLRenderer } from 'three';
import type { FrameSystem } from '../types/system';
import type { Milliseconds } from '../types/units';
import { GpuTimer } from '../utils/gpuTimer';

/**
 * Per-frame render statistics (B-2, B-9, B-10, B-11).
 *
 * ## Why `info.autoReset` is turned off
 *
 * Three.js resets `renderer.info` at the start of every `render()` call. The effect composer
 * calls `render()` once per pass, so with the default behaviour `info.render.calls` reports the
 * cost of the *last post-processing pass* — typically two triangles — rather than the frame.
 * Every draw-call and triangle figure read that way is meaningless.
 *
 * Turning autoReset off and resetting once per frame, from a system guaranteed to run before
 * anything renders, makes the counters cover the whole frame: main pass, shadow pass,
 * reflection pass and all post passes.
 *
 * Because this system runs *before* the composer, the values it reads at tick N are the totals
 * accumulated during frame N-1. That one-frame lag is irrelevant at the overlay's refresh rate
 * and is the price of counting the entire frame rather than a fragment of it.
 */
export interface RenderStats {
  drawCalls: number;
  triangles: number;
  points: number;
  lines: number;
  geometries: number;
  textures: number;
  programs: number;
  /** GPU time for the frame, or -1 when the timer extension is unavailable. */
  gpuMs: Milliseconds;
  gpuTimingAvailable: boolean;
}

export class RenderStatsSystem implements FrameSystem {
  readonly id = 'renderStats' as const;

  readonly #renderer: WebGLRenderer;
  readonly #gpuTimer: GpuTimer;

  /** Mutated in place and read by the metric provider; never reallocated. */
  readonly #stats: RenderStats = {
    drawCalls: 0,
    triangles: 0,
    points: 0,
    lines: 0,
    geometries: 0,
    textures: 0,
    programs: 0,
    gpuMs: -1,
    gpuTimingAvailable: false,
  };

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer;
    this.#renderer.info.autoReset = false;
    this.#gpuTimer = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
    this.#stats.gpuTimingAvailable = this.#gpuTimer.available;
  }

  get stats(): Readonly<RenderStats> {
    return this.#stats;
  }

  update(): void {
    const info = this.#renderer.info;

    this.#stats.drawCalls = info.render.calls;
    this.#stats.triangles = info.render.triangles;
    this.#stats.points = info.render.points;
    this.#stats.lines = info.render.lines;
    this.#stats.geometries = info.memory.geometries;
    this.#stats.textures = info.memory.textures;
    this.#stats.programs = info.programs?.length ?? 0;

    this.#gpuTimer.poll();
    this.#stats.gpuMs = this.#gpuTimer.lastMs;

    info.reset();
    this.#gpuTimer.end();
    this.#gpuTimer.begin();
  }

  dispose(): void {
    this.#gpuTimer.dispose();
    this.#renderer.info.autoReset = true;
  }
}

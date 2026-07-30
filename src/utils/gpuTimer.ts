import type { Milliseconds } from '../types/units';

/**
 * GPU timing via `EXT_disjoint_timer_query_webgl2` (B-2 measurement).
 *
 * CPU-side timing around a draw call measures *submission*, not execution — the GPU runs
 * asynchronously, so a renderer that submits in 0.4 ms may still take 11 ms to draw. Without a
 * timer query the render budget cannot be measured, only guessed at.
 *
 * Two properties of the extension drive this design:
 *
 *  - **Only one `TIME_ELAPSED` query may be active at a time**, and results are not available
 *    until some frames later. A ring of queries is therefore issued round-robin and polled for
 *    completion, so timing never stalls the pipeline waiting for a result.
 *  - **Results may be invalid.** If `GPU_DISJOINT_EXT` is set, the GPU was interrupted (power
 *    state change, context switch) and every in-flight result is meaningless. A timer that
 *    ignores the disjoint flag reports fiction, so those results are discarded rather than
 *    averaged in.
 *
 * The extension is frequently unavailable — browsers restrict it for fingerprinting reasons.
 * That is a supported outcome, not a failure: `available` is false, `lastMs` stays at -1, and
 * callers fall back to CPU submission time plus manual DevTools verification.
 */

interface TimerExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

const QUERY_RING = 5;

export class GpuTimer {
  readonly #gl: WebGL2RenderingContext;
  readonly #ext: TimerExtension | null;
  readonly #queries: WebGLQuery[] = [];
  readonly #pending: WebGLQuery[] = [];
  #active: WebGLQuery | null = null;
  #next = 0;
  #lastMs: Milliseconds = -1;
  #disposed = false;

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
    this.#ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;

    if (this.#ext !== null) {
      for (let i = 0; i < QUERY_RING; i++) {
        this.#queries.push(gl.createQuery());
      }
    }
  }

  get available(): boolean {
    return this.#ext !== null && this.#queries.length > 0;
  }

  /** Most recent valid GPU time, or -1 if none has resolved yet. */
  get lastMs(): Milliseconds {
    return this.#lastMs;
  }

  begin(): void {
    if (this.#disposed || this.#ext === null || this.#active !== null) return;

    const query = this.#queries[this.#next % this.#queries.length];
    if (query === undefined || this.#pending.includes(query)) return;

    this.#next++;
    this.#active = query;
    this.#gl.beginQuery(this.#ext.TIME_ELAPSED_EXT, query);
  }

  end(): void {
    if (this.#disposed || this.#ext === null || this.#active === null) return;

    this.#gl.endQuery(this.#ext.TIME_ELAPSED_EXT);
    this.#pending.push(this.#active);
    this.#active = null;
  }

  /**
   * Resolves whichever queries have completed. Called once per frame; never blocks.
   */
  poll(): void {
    if (this.#disposed || this.#ext === null || this.#pending.length === 0) return;

    const gl = this.#gl;
    const disjoint = gl.getParameter(this.#ext.GPU_DISJOINT_EXT) as boolean;

    if (disjoint) {
      /* Every in-flight measurement spans the interruption and is unusable. */
      this.#pending.length = 0;
      return;
    }

    for (let i = this.#pending.length - 1; i >= 0; i--) {
      const query = this.#pending[i]!;
      const ready = gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) as boolean;
      if (!ready) continue;

      const nanoseconds = gl.getQueryParameter(query, gl.QUERY_RESULT) as number;
      this.#lastMs = nanoseconds / 1_000_000;
      this.#pending.splice(i, 1);
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;

    if (this.#active !== null && this.#ext !== null) {
      this.#gl.endQuery(this.#ext.TIME_ELAPSED_EXT);
      this.#active = null;
    }
    for (const query of this.#queries) {
      this.#gl.deleteQuery(query);
    }
    this.#queries.length = 0;
    this.#pending.length = 0;
  }
}

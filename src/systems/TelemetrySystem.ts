import { useAppStore } from '../state/store';
import type { FrameSystem } from '../types/system';
import type { Milliseconds } from '../types/units';
import type { PerfProbe } from '../utils/perf';

/** FR-HUD-4: React must not re-render sixty times a second for a frame counter. */
const FLUSH_INTERVAL_MS: Milliseconds = 100;

/**
 * Copies frame telemetry from the probe into cold state at 10 Hz.
 *
 * This is the single sanctioned bridge from hot data to the store. Everything else the probe
 * measures stays out of React entirely; these four numbers cross over only because the HUD
 * exists to display them.
 */
export class TelemetrySystem implements FrameSystem {
  readonly id = 'telemetry' as const;

  readonly #perf: PerfProbe;
  #lastFlushMs: Milliseconds = 0;

  constructor(perf: PerfProbe) {
    this.#perf = perf;
  }

  update(): void {
    const now = performance.now();
    if (now - this.#lastFlushMs < FLUSH_INTERVAL_MS) return;
    this.#lastFlushMs = now;

    const snapshot = this.#perf.snapshot();
    const state = useAppStore.getState();

    /* Skip the write when nothing moved. Zustand notifies subscribers on every `set`, so an
       unconditional flush would wake the HUD ten times a second even on a static scene. */
    if (state.fps === snapshot.fps && state.frameP90 === snapshot.frameP90) return;

    state.setTelemetry({
      fps: snapshot.fps,
      frameP90: snapshot.frameP90,
      /* Populated by the tracking source in Milestone 6. */
      inferenceHz: state.inferenceHz,
      sampleAge: state.sampleAge,
    });
  }
}

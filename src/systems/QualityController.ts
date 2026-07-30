import { QUALITY_HYSTERESIS, TIER_ORDER } from '../config/quality.config';
import { useAppStore } from '../state/store';
import type { QualityTier } from '../types/quality';
import type { FrameSystem } from '../types/system';
import type { Milliseconds } from '../types/units';
import type { PerfProbe } from '../utils/perf';

/**
 * Automatic quality-tier management (NFR-PRF-8).
 *
 * Three properties make this terminate rather than oscillate, which is the failure mode the
 * requirement explicitly forbids:
 *
 *  1. **Asymmetry.** Demotion needs 3 s of evidence; promotion needs 10 s. Dropping quality to
 *     recover a frame rate should be quick; raising it — and risking dropping it straight back —
 *     should demand proof.
 *  2. **A minimum interval** between any two changes, so a borderline machine cannot flicker.
 *  3. **A sticky floor.** After two demotions, promotion is disabled for the session. Without
 *     it, a machine that sits exactly at a threshold could alternate indefinitely; with it, the
 *     controller provably reaches a fixed point.
 *
 * A user override pins the tier permanently. Their explicit choice outranks the heuristic, and
 * silently overriding it later would be worse than a few dropped frames.
 */
export class QualityController implements FrameSystem {
  readonly id = 'quality' as const;

  readonly #perf: PerfProbe;
  #aboveSinceMs: Milliseconds | null = null;
  #belowSinceMs: Milliseconds | null = null;
  #lastChangeMs: Milliseconds = 0;
  /** Grace period before any automatic change, so load-time stalls do not demote immediately. */
  #startedAtMs: Milliseconds = 0;

  constructor(perf: PerfProbe) {
    this.#perf = perf;
    this.#startedAtMs = performance.now();
    this.#lastChangeMs = this.#startedAtMs;
  }

  update(): void {
    const state = useAppStore.getState();
    if (state.userOverride) return;

    const now = performance.now();
    /* Startup is dominated by shader compilation and asset decode. Judging the steady-state
       frame rate during it would demote every machine on its first three seconds. */
    if (now - this.#startedAtMs < QUALITY_HYSTERESIS.demoteSustainedMs) return;

    const snapshot = this.#perf.snapshot();
    if (snapshot.sampleCount === 0) return;

    const p90 = snapshot.frameP90;

    if (p90 > QUALITY_HYSTERESIS.demoteAboveMs) {
      this.#belowSinceMs = null;
      this.#aboveSinceMs ??= now;
      if (now - this.#aboveSinceMs >= QUALITY_HYSTERESIS.demoteSustainedMs) {
        this.#tryChange(state.tier, -1, now);
      }
      return;
    }

    if (p90 < QUALITY_HYSTERESIS.promoteBelowMs) {
      this.#aboveSinceMs = null;
      this.#belowSinceMs ??= now;

      if (state.demotions >= QUALITY_HYSTERESIS.stickyFloorAfterDemotions) return;
      if (now - this.#belowSinceMs >= QUALITY_HYSTERESIS.promoteSustainedMs) {
        this.#tryChange(state.tier, 1, now);
      }
      return;
    }

    /* Inside the dead band between the two thresholds: neither timer should accumulate. */
    this.#aboveSinceMs = null;
    this.#belowSinceMs = null;
  }

  #tryChange(current: QualityTier, direction: -1 | 1, now: Milliseconds): void {
    if (now - this.#lastChangeMs < QUALITY_HYSTERESIS.minIntervalMs) return;

    const index = TIER_ORDER.indexOf(current);
    const next = TIER_ORDER[index + direction];
    if (next === undefined) return;

    useAppStore.getState().setTier(next, 'auto');
    this.#lastChangeMs = now;
    this.#aboveSinceMs = null;
    this.#belowSinceMs = null;
  }
}

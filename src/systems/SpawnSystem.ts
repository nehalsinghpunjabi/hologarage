import {
  SPAWN_DURATION_MS,
  createSpawnTimeline,
  type SpawnTimeline,
} from '../animations/spawnTimeline';
import { useAppStore } from '../state/store';
import type { FrameSystem } from '../types/system';
import type { Milliseconds, Seconds } from '../types/units';
import type { VehicleRuntime } from './VehicleRuntime';

/**
 * Drives the materialization sequence (FR-SPN-1 … FR-SPN-5).
 *
 * ## Interruption safety (FR-SPN-3)
 *
 * The sequence advances on wall-clock time from the moment it starts, not on presence. Losing
 * hand tracking mid-spawn therefore cannot strand the vehicle half-materialized: the timeline
 * finishes regardless, and the grace-period behaviour applies afterwards. The alternative —
 * gating progress on tracking — produces a car frozen at 40% dissolve, which looks like a bug and
 * has no recovery path.
 *
 * ## Once per session (FR-SPN-4)
 *
 * A second open palm is a no-op. Re-running the sequence on an already-materialized vehicle would
 * dissolve it away and rebuild it, which reads as a glitch rather than as a command.
 */
export class SpawnSystem implements FrameSystem {
  readonly id = 'spawn' as const;

  readonly #vehicle: VehicleRuntime;
  readonly #timeline: SpawnTimeline;
  #startedAt: Milliseconds | null = null;
  #complete = false;

  constructor(vehicle: VehicleRuntime) {
    this.#vehicle = vehicle;
    this.#timeline = createSpawnTimeline();
  }

  get progress(): SpawnTimeline['progress'] {
    return this.#timeline.progress;
  }

  get spawned(): boolean {
    return this.#startedAt !== null;
  }

  get complete(): boolean {
    return this.#complete;
  }

  /** Begins materialization. Ignored if already running or finished. */
  begin(): void {
    if (this.#startedAt !== null) return;
    if (this.#vehicle.rig === null) return;

    this.#startedAt = performance.now();
    this.#complete = false;
    this.#timeline.reset();
    useAppStore.getState().setVehicleStatus('spawning');
  }

  update(_delta: Seconds, elapsed: Seconds): void {
    const rig = this.#vehicle.rig;
    if (rig === null) return;

    /* Shimmer and scanlines read `uTime`, which nothing ever wrote — the hologram's animated
       surface has been static since it was introduced. */
    rig.uniforms.uTime.value = elapsed;

    /* The dissolve measures height along the car's own axis, so every mesh's world position has
       to come back into root space. `matrixWorld` is refreshed by the renderer after systems run,
       so this trails by one frame — invisible on a height threshold, and far cheaper than forcing
       a world-matrix update here. */
    rig.uniforms.uHoloRootInverse.value.copy(rig.root.matrixWorld).invert();

    if (this.#startedAt === null) {
      /* Before spawn the vehicle is fully dissolved — present in the graph but invisible, so the
         first frame of the sequence has nothing to pop in. */
      rig.uniforms.uMaterialize.value = 0;
      return;
    }

    const elapsedMs = performance.now() - this.#startedAt;
    this.#timeline.seek(elapsedMs);
    rig.uniforms.uMaterialize.value = this.#timeline.progress.materialize;

    if (!this.#complete && elapsedMs >= SPAWN_DURATION_MS) {
      this.#complete = true;
      useAppStore.getState().setVehicleStatus('active');
    }
  }

  reset(): void {
    this.#startedAt = null;
    this.#complete = false;
    this.#timeline.reset();
  }

  dispose(): void {
    this.#timeline.dispose();
  }
}

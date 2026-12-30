import type { FrameSystem, FrameSystemId } from '../types/system';
import type { Milliseconds, Seconds } from '../types/units';
import { PerfStage, type PerfProbe, type PerfStageId } from '../utils/perf';
import { report } from '../state/faults';

/**
 * The single owner of the frame (ADR-4).
 *
 * One `useFrame` callback drives every system from the ordered list below. That buys three
 * things a scattered `useFrame`-per-system design cannot: a deterministic execution order that
 * lives in one readable place, one instrumentation point for the whole frame, and one place to
 * catch a throwing system before it throws sixty times a second.
 */

/**
 * The canonical per-frame execution order (ARCHITECTURE.md §6.2).
 *
 * Systems register themselves; this array decides when they run. A system whose id is absent
 * here cannot be registered, which makes "I added a system and forgot to think about ordering"
 * a startup error rather than a subtle frame-order bug.
 */
export const FRAME_ORDER: readonly FrameSystemId[] = [
  'renderStats',
  'perception',
  'gestures',
  'selection',
  'intent',
  'intentDrain',
  'spawn',
  'doors',
  'wheels',
  'engine',
  'manipulation',
  'camera',
  'environment',
  'mixer',
  'audio',
  'quality',
  'telemetry',
];

/** Maps a system to the perf stage it is measured under. */
const STAGE_BY_SYSTEM: Readonly<Record<FrameSystemId, PerfStageId>> = {
  renderStats: PerfStage.Telemetry,
  perception: PerfStage.Perception,
  gestures: PerfStage.Gestures,
  selection: PerfStage.Selection,
  intent: PerfStage.Intent,
  intentDrain: PerfStage.Systems,
  spawn: PerfStage.Spawn,
  doors: PerfStage.Doors,
  wheels: PerfStage.Wheels,
  engine: PerfStage.Engine,
  manipulation: PerfStage.Manipulation,
  camera: PerfStage.Systems,
  environment: PerfStage.Systems,
  mixer: PerfStage.Mixer,
  audio: PerfStage.Audio,
  quality: PerfStage.Quality,
  telemetry: PerfStage.Telemetry,
};

/**
 * Frame deltas are clamped before reaching any system.
 *
 * A backgrounded tab, a breakpoint, or a long GC produces a delta of seconds. Fed to a spring
 * integrator that becomes an explosion — a door that snaps through its limit, a wheel spun to
 * an absurd velocity. Clamping to roughly four frames means a stall shows as a brief pause
 * rather than as corrupted state.
 */
const MAX_DELTA: Seconds = 1 / 15;

export class FrameOrchestrator {
  readonly #perf: PerfProbe;
  readonly #systems = new Map<FrameSystemId, FrameSystem>();
  #ordered: FrameSystem[] = [];
  /** Systems that threw are disabled for the session rather than allowed to throw every frame. */
  readonly #disabled = new Set<FrameSystemId>();

  #running = false;
  #elapsed: Seconds = 0;
  #frameCount = 0;

  constructor(perf: PerfProbe) {
    this.#perf = perf;
  }

  get running(): boolean {
    return this.#running;
  }

  get frameCount(): number {
    return this.#frameCount;
  }

  get elapsed(): Seconds {
    return this.#elapsed;
  }

  /** Registers a system and returns its unregister function, for effect cleanup. */
  register(system: FrameSystem): () => void {
    if (!FRAME_ORDER.includes(system.id)) {
      throw new Error(
        `System "${system.id}" is not present in FRAME_ORDER. Add it there first so its ` +
          `execution order is an explicit decision — see ARCHITECTURE.md §6.2.`,
      );
    }
    if (this.#systems.has(system.id)) {
      throw new Error(`System "${system.id}" is already registered.`);
    }

    this.#systems.set(system.id, system);
    this.#resort();

    return () => {
      this.#systems.delete(system.id);
      this.#resort();
    };
  }

  start(): void {
    this.#running = true;
  }

  /** Halts system updates — used while the WebGL context is lost (FR-ERR-4). */
  stop(): void {
    this.#running = false;
  }

  /**
   * Advances one frame. Called from a single `useFrame(…, 0)`; the effect composer renders
   * afterwards at priority 1.
   */
  tick(rawDelta: Seconds, now: Milliseconds): void {
    if (!this.#running) return;

    const delta = rawDelta > MAX_DELTA ? MAX_DELTA : rawDelta;
    this.#elapsed += delta;
    this.#frameCount++;

    /* Frame timing runs in every build: `QualityController` decides from it. Only the per-stage
       breakdown below is instrumentation. */
    this.#perf.beginFrame(now);

    for (let i = 0; i < this.#ordered.length; i++) {
      const system = this.#ordered[i]!;
      if (this.#disabled.has(system.id)) continue;

      if (__PERF_ENABLED__) {
        const stage = STAGE_BY_SYSTEM[system.id];
        this.#perf.beginStage(stage, performance.now());
        this.#runSystem(system, delta);
        this.#perf.endStage(stage, performance.now());
      } else {
        this.#runSystem(system, delta);
      }
    }

    this.#perf.endFrame(performance.now());
  }

  /**
   * A system that throws is disabled and reported, not rethrown.
   *
   * Letting it propagate would unmount the canvas via the error boundary — losing the scene,
   * the diagnostics, and any chance of seeing what happened. Disabling one system degrades the
   * experience in a way the user can see and the fault list can explain.
   */
  #runSystem(system: FrameSystem, delta: Seconds): void {
    try {
      system.update(delta, this.#elapsed);
    } catch (error) {
      this.#disabled.add(system.id);
      report(
        'SYSTEM_DISABLED',
        'degraded',
        `The ${system.id} system stopped and has been disabled for this session.`,
        error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      );
      console.error(`[HoloGarage] system "${system.id}" threw and was disabled`, error);
    }
  }

  #resort(): void {
    this.#ordered = FRAME_ORDER.map((id) => this.#systems.get(id)).filter(
      (system): system is FrameSystem => system !== undefined,
    );
  }
}

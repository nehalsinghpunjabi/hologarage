import { clearFault, report } from '../state/faults';
import { useAppStore } from '../state/store';
import { CameraService } from './CameraService';
import { MainThreadTrackingSource } from './MainThreadTrackingSource';
import { PerceptionSystem } from './PerceptionSystem';
import { WorkerTrackingSource } from './WorkerTrackingSource';
import type { HandTrackingSource } from './contracts';
import type { TrackingSignals } from './TrackingSignals';
import type { FrameSystem } from '../types/system';
import type { HandFrame } from '../types/tracking';

const EMPTY_HANDS: readonly HandFrame[] = [];

/** Lifecycle owner: camera, source selection, visibility suspension, and orchestrator registration. */
export class TrackingRuntime {
  /* Retry runs the runtime's own startup, not just the camera's — see `CameraService`. */
  readonly #camera = new CameraService(() => void this.start());
  #source: HandTrackingSource | null = null;
  /* Bumped by every teardown, so a `start` still awaiting the camera or MediaPipe can tell that it
     has been superseded and must not install itself over whatever replaced it. */
  #attempt = 0;
  readonly #streamListeners = new Set<(stream: MediaStream | null) => void>();
  #system: PerceptionSystem | null = null;
  #unregister: (() => void) | null = null;
  readonly #orchestrator: { register(system: FrameSystem): () => void };
  readonly #signals: TrackingSignals;
  constructor(
    orchestrator: { register(system: FrameSystem): () => void },
    signals: TrackingSignals,
  ) {
    this.#orchestrator = orchestrator;
    this.#signals = signals;
  }

  /**
   * The live hand frames, or an empty list before a stream opens.
   *
   * `GestureSystem` reads through this rather than holding a `PerceptionSystem` reference,
   * because perception is constructed asynchronously once the camera resolves while the gesture
   * stage is registered at startup.
   */
  get hands(): readonly HandFrame[] {
    return this.#system?.samples.frames ?? EMPTY_HANDS;
  }

  /**
   * The live camera stream, for presenting the feed as the scene's backdrop.
   *
   * Exposed as a subscription rather than a store field: a `MediaStream` is a live DOM object,
   * not serializable state, and the store is for discrete values the UI renders (ADR-3). The
   * camera is also acquired long after mount, so a getter alone would be read before it exists.
   */
  get stream(): MediaStream | null {
    return this.#camera.stream;
  }

  onStream(listener: (stream: MediaStream | null) => void): () => void {
    this.#streamListeners.add(listener);
    /* Emit immediately: a subscriber mounting after the camera opened would otherwise wait for a
       change that already happened and show nothing. */
    listener(this.#camera.stream);
    return () => this.#streamListeners.delete(listener);
  }

  #emitStream(): void {
    for (const listener of this.#streamListeners) listener(this.#camera.stream);
  }
  async start(): Promise<void> {
    /* `start` is now reachable twice — the camera fault's Retry calls it. Without tearing the
       previous attempt down first, a retry would leave the old worker running and its
       `PerceptionSystem` still registered with the orchestrator, so two sources would write hand
       frames into two systems every frame. */
    this.#teardown();
    const attempt = this.#attempt;
    useAppStore.getState().setTrackingStatus('initializing');
    try {
      const stream = await this.#camera.start();
      if (attempt !== this.#attempt) return;
      /* Published before inference is wired: the feed is the backdrop now, so the user should see
         themselves the instant the camera opens rather than waiting on MediaPipe. */
      this.#emitStream();
      const source = await this.#selectSource();
      if (attempt !== this.#attempt) {
        source.dispose();
        return;
      }
      await source.bind(stream);
      this.#install(source);
      useAppStore.getState().setTrackingSource(source.kind);
      useAppStore.getState().setTrackingStatus('ready');
      /* A retry that succeeds has to retract the failure it is retrying. Without this the fault
         raised by the previous attempt — "Hand tracking could not be initialized" — stayed in the
         HUD while tracking was demonstrably running, which is worse than no message at all. The
         worker fault clears only when the worker actually won; a fallback must keep saying so. */
      clearFault('TRACKING_UNAVAILABLE');
      if (source.kind === 'worker') clearFault('TRACKING_WORKER_FAILED');
      document.addEventListener('visibilitychange', this.#visibility);
    } catch (error) {
      if (attempt !== this.#attempt) return;
      useAppStore.getState().setTrackingStatus('unavailable');
      report(
        'TRACKING_UNAVAILABLE',
        'degraded',
        'Hand tracking could not be initialized.',
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  /** Uses a ready-made source in place of the camera. The performance gate drives the app this way. */
  attach(source: HandTrackingSource): void {
    this.#teardown();
    this.#install(source);
    useAppStore.getState().setTrackingStatus('ready');
  }

  #install(source: HandTrackingSource): void {
    this.#source = source;
    this.#system = new PerceptionSystem(source, this.#signals);
    this.#unregister = this.#orchestrator.register(this.#system);
  }

  dispose(): void {
    document.removeEventListener('visibilitychange', this.#visibility);
    this.#teardown();
    this.#camera.stop();
    this.#emitStream();
    this.#streamListeners.clear();
  }

  /** Releases whatever a previous `start` created. Safe to call when nothing was created. */
  #teardown(): void {
    this.#attempt++;
    this.#unregister?.();
    this.#system?.dispose();
    this.#source?.dispose();
    this.#unregister = null;
    this.#system = null;
    this.#source = null;
  }
  #visibility = (): void => {
    if (document.hidden) this.#source?.suspend();
    else this.#source?.resume();
  };
  async #selectSource(): Promise<HandTrackingSource> {
    const worker = new WorkerTrackingSource();
    try {
      await worker.init();
      return worker;
    } catch (error) {
      /* Otherwise the failed worker keeps running, and downloading, beside its replacement. */
      worker.dispose();
      report(
        'TRACKING_WORKER_FAILED',
        'warning',
        'Worker tracking is unavailable; using compatibility tracking.',
        error instanceof Error ? error.message : String(error),
      );
      const main = new MainThreadTrackingSource();
      await main.init();
      return main;
    }
  }
}

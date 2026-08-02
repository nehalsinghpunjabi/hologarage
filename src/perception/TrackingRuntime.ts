import { report } from '../state/faults';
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
  readonly #camera = new CameraService();
  #source: HandTrackingSource | null = null;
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
  async start(): Promise<void> {
    useAppStore.getState().setTrackingStatus('initializing');
    try {
      const stream = await this.#camera.start();
      this.#source = await this.#selectSource();
      await this.#source.bind(stream);
      this.#system = new PerceptionSystem(this.#source, this.#signals);
      this.#unregister = this.#orchestrator.register(this.#system);
      useAppStore.getState().setTrackingSource(this.#source.kind);
      useAppStore.getState().setTrackingStatus('ready');
      document.addEventListener('visibilitychange', this.#visibility);
    } catch (error) {
      useAppStore.getState().setTrackingStatus('unavailable');
      report(
        'TRACKING_UNAVAILABLE',
        'degraded',
        'Hand tracking could not be initialized.',
        error instanceof Error ? error.message : String(error),
      );
    }
  }
  dispose(): void {
    document.removeEventListener('visibilitychange', this.#visibility);
    this.#unregister?.();
    this.#system?.dispose();
    this.#source?.dispose();
    this.#camera.stop();
  }
  #visibility = (): void => {
    if (document.hidden) this.#source?.suspend();
    else this.#source?.resume();
  };
  async #selectSource(): Promise<HandTrackingSource> {
    try {
      const worker = new WorkerTrackingSource();
      await worker.init();
      return worker;
    } catch (error) {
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

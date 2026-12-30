import { LANDMARK_COUNT, TRACKING_CONFIG } from '../config/tracking.config';
import { report } from '../state/faults';
import type { Handedness } from '../types/tracking';
import type { HandTrackingSource, TrackingSample, WorkerInitConfig } from './contracts';

interface WorkerSample {
  readonly type: 'sample';
  readonly timestamp: number;
  readonly inferenceMs: number;
  readonly handCount: number;
  readonly landmarks: ArrayBuffer;
  readonly world: ArrayBuffer;
  readonly hands: Handedness[];
  readonly confidence: number[];
}
/**
 * Reports which primitives this browser is missing for worker inference, in order.
 *
 * Both are checked on the **main thread**, which is where they are now used: the processor is
 * constructed here and only its `readable` crosses into the worker. The previous check also
 * required `OffscreenCanvas`, which nothing in this path has ever used — it would have rejected
 * worker inference on a browser fully capable of running it.
 *
 * Transferable streams are probed rather than assumed. `structuredClone` performs exactly the
 * serialization `postMessage` does, so a browser that cannot transfer a `ReadableStream` fails
 * here — at capability detection, where it becomes an honest fallback — instead of throwing
 * `DataCloneError` later from `bind`, after the camera is already open.
 */
function missingWorkerCapabilities(): string[] {
  const missing: string[] = [];
  if (!('MediaStreamTrackProcessor' in globalThis)) missing.push('MediaStreamTrackProcessor');

  try {
    const probe = new ReadableStream();
    structuredClone(probe, { transfer: [probe] });
  } catch {
    missing.push('transferable ReadableStream');
  }
  return missing;
}

/** Preferred source. Worker support is validated at init; runtime startup falls back if it fails. */
export class WorkerTrackingSource implements HandTrackingSource {
  readonly kind = 'worker' as const;
  #worker: Worker | null = null;
  #callback: ((sample: TrackingSample) => void) | null = null;
  /* Init settles once; failures after that need somewhere to go other than a dead `reject`. */
  #initialized = false;

  /**
   * Reports a worker failure that arrives after `init` has already succeeded.
   *
   * A source that dies mid-session is worse than one that never started: tracking simply stops,
   * and every downstream reading — no hands, stale sample age — is indistinguishable from the
   * user having left the frame. This raises it as a degraded fault so the HUD says so.
   */
  #fail(error: Error): void {
    if (!this.#initialized) return;
    report('TRACKING_WORKER_FAILED', 'degraded', 'Worker hand tracking stopped.', error.message);
  }
  async init(): Promise<void> {
    const missing = missingWorkerCapabilities();
    if (missing.length > 0) {
      throw new Error(`Worker tracking primitives are unavailable: ${missing.join(', ')}.`);
    }
    /* A **classic** worker — no `{ type: 'module' }`, and not the `?worker` helper, whose dev
       wrapper hardcodes `type: 'module'` whatever `worker.format` says. MediaPipe bootstraps
       through `importScripts`, which module workers do not support. `tracking.worker.ts` emits no
       import statements precisely so it parses as a classic script here and as an `iife` bundle
       in the build. See that file's header. */
    this.#worker = new Worker(new URL('./tracking.worker.ts', import.meta.url));
    await new Promise<void>((resolve, reject) => {
      const worker = this.#worker!;
      const timeout = window.setTimeout(() => {
        reject(new Error('Tracking worker timed out.'));
      }, TRACKING_CONFIG.workerStartupMs);
      worker.onmessage = (
        event: MessageEvent<{ type: 'ready' | 'error'; reason?: string } | WorkerSample>,
      ) => {
        if (event.data.type === 'ready') {
          window.clearTimeout(timeout);
          resolve();
        } else if (event.data.type === 'error') {
          window.clearTimeout(timeout);
          /* Carry the worker's reason into the rejection so the fallback to the main thread is
             an informed decision in the log rather than an unexplained downgrade. */
          const reason = (event.data as { reason?: string }).reason;
          const error = new Error(
            reason === undefined ? 'Tracking worker failed.' : `Tracking worker failed — ${reason}`,
          );
          /* Before init settles this rejects and the runtime falls back. Afterwards `reject` is
             inert, so the same message would vanish — which is how a worker that stopped
             delivering frames could look indistinguishable from a hand simply being absent. */
          reject(error);
          this.#fail(error);
        } else this.#sample(event.data as WorkerSample);
      };
      /* A worker that fails to *parse* never runs our handler, so the only signal is `onerror`.
         Without this the init promise sat until the 5 s timeout and reported a timeout instead of
         the real load failure. */
      worker.onerror = (event) => {
        window.clearTimeout(timeout);
        const error = new Error(`Tracking worker failed to load — ${event.message}`);
        reject(error);
        this.#fail(error);
      };
      /* Config travels in the message rather than through an import, so the worker stays free of
         module edges while `tracking.config` remains the single source of truth. */
      const config: WorkerInitConfig = {
        landmarkCount: LANDMARK_COUNT,
        maxHands: TRACKING_CONFIG.maxHands,
      };
      worker.postMessage({ type: 'init', config });
    });
    this.#initialized = true;
  }
  bind(stream: MediaStream): Promise<void> {
    const track = stream.getVideoTracks()[0];
    if (track === undefined || this.#worker === null)
      return Promise.reject(new Error('No video track or worker.'));

    /**
     * The **track itself is not transferable**, and passing it in the transfer list is what
     * produced "Value at index 0 does not have a transferable type". Transferable
     * `MediaStreamTrack` exists only as an origin-trial/flagged feature; in shipping Chromium a
     * track can be neither cloned nor transferred, so there is no message shape that moves one.
     *
     * What *is* transferable is a `ReadableStream`. So the processor is constructed here, on the
     * main thread, and only its `readable` crosses the boundary — verified end to end: real
     * `VideoFrame` objects arrive in the worker this way. Constructing the processor costs
     * nothing per frame; the frames themselves are produced on the decoder's thread and are
     * never copied. Inference still happens entirely in the worker.
     */
    const readable = new MediaStreamTrackProcessor({ track }).readable;
    this.#worker.postMessage({ type: 'bind', readable }, [readable]);
    return Promise.resolve();
  }
  onSample(callback: (sample: TrackingSample) => void): () => void {
    this.#callback = callback;
    return () => {
      if (this.#callback === callback) this.#callback = null;
    };
  }
  suspend(): void {
    this.#worker?.postMessage({ type: 'suspend' });
  }
  resume(): void {
    this.#worker?.postMessage({ type: 'resume' });
  }
  dispose(): void {
    this.#worker?.terminate();
    this.#worker = null;
    this.#callback = null;
  }
  #sample(data: WorkerSample): void {
    const sample: TrackingSample = {
      /* Into this thread's clock. Compared raw, every sample looked as old as the worker's start-up
         delay — many seconds — which silently disabled interpolation between samples. */
      timestamp: data.timestamp - performance.timeOrigin,
      inferenceMs: data.inferenceMs,
      handCount: data.handCount,
      landmarks: new Float32Array(data.landmarks),
      worldLandmarks: new Float32Array(data.world),
      handedness: data.hands,
      confidence: data.confidence,
    };
    this.#callback?.(sample);
    this.#worker?.postMessage({ type: 'recycle', landmarks: data.landmarks, world: data.world }, [
      data.landmarks,
      data.world,
    ]);
  }
}

import type { Handedness } from '../types/tracking';
import type { HandTrackingSource, TrackingSample } from './contracts';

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
/** Preferred source. Worker support is validated at init; runtime startup falls back if it fails. */
export class WorkerTrackingSource implements HandTrackingSource {
  readonly kind = 'worker' as const;
  #worker: Worker | null = null;
  #callback: ((sample: TrackingSample) => void) | null = null;
  async init(): Promise<void> {
    if (!('MediaStreamTrackProcessor' in globalThis) || !('OffscreenCanvas' in globalThis))
      throw new Error('Worker tracking primitives are unavailable.');
    this.#worker = new Worker(new URL('./tracking.worker.ts', import.meta.url), { type: 'module' });
    await new Promise<void>((resolve, reject) => {
      const worker = this.#worker!;
      const timeout = window.setTimeout(() => {
        reject(new Error('Tracking worker timed out.'));
      }, 5000);
      worker.onmessage = (event: MessageEvent<{ type: 'ready' | 'error' } | WorkerSample>) => {
        if (event.data.type === 'ready') {
          window.clearTimeout(timeout);
          resolve();
        } else if (event.data.type === 'error') {
          window.clearTimeout(timeout);
          reject(new Error('Tracking worker failed to initialize.'));
        } else this.#sample(event.data as WorkerSample);
      };
      worker.postMessage({ type: 'init' });
    });
  }
  bind(stream: MediaStream): Promise<void> {
    const track = stream.getVideoTracks()[0];
    if (track === undefined || this.#worker === null)
      return Promise.reject(new Error('No video track or worker.'));
    this.#worker.postMessage({ type: 'bind', track }, [track]);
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
      timestamp: data.timestamp,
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

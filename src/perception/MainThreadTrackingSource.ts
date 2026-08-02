import type { HandLandmarker, HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { LANDMARK_COUNT, TRACKING_CONFIG } from '../config/tracking.config';
import type { Handedness } from '../types/tracking';
import {
  HAND_COUNT,
  LANDMARK_COMPONENTS,
  type HandTrackingSource,
  type TrackingSample,
} from './contracts';

const WASM_PATH = '/mediapipe/wasm';
const MODEL_PATH = '/mediapipe/hand_landmarker.task';

/** Compatibility source. It deliberately shares the same packed sample contract as the worker. */
export class MainThreadTrackingSource implements HandTrackingSource {
  readonly kind = 'main' as const;
  #landmarker: HandLandmarker | null = null;
  #video: HTMLVideoElement | null = null;
  #callback: ((sample: TrackingSample) => void) | null = null;
  #timer: number | null = null;
  #suspended = false;
  readonly #landmarks = new Float32Array(HAND_COUNT * LANDMARK_COMPONENTS);
  readonly #world = new Float32Array(HAND_COUNT * LANDMARK_COMPONENTS);
  readonly #hands: Handedness[] = [];
  readonly #confidence: number[] = [];
  async init(): Promise<void> {
    /* Imported dynamically so the MediaPipe runtime stays out of the entry chunk
       (ARCHITECTURE.md §13.3, B-18). A static import pulled ~50 KiB gzipped into the initial
       bundle for a path that only runs when the worker source is unavailable — and the worker
       carries its own copy in its own chunk, so the entry copy was pure weight on every load. */
    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks(WASM_PATH);
    this.#landmarker = await HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands: TRACKING_CONFIG.maxHands,
      minHandDetectionConfidence: TRACKING_CONFIG.minHandDetectionConfidence,
      minHandPresenceConfidence: TRACKING_CONFIG.minHandPresenceConfidence,
      minTrackingConfidence: TRACKING_CONFIG.minTrackingConfidence,
    });
  }
  async bind(stream: MediaStream): Promise<void> {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    this.#video = video;
    this.#schedule();
  }
  onSample(callback: (sample: TrackingSample) => void): () => void {
    this.#callback = callback;
    return () => {
      if (this.#callback === callback) this.#callback = null;
    };
  }
  suspend(): void {
    this.#suspended = true;
    if (this.#timer !== null) window.clearTimeout(this.#timer);
    this.#timer = null;
  }
  resume(): void {
    if (!this.#suspended) return;
    this.#suspended = false;
    this.#schedule();
  }
  dispose(): void {
    this.suspend();
    this.#landmarker?.close();
    this.#landmarker = null;
    this.#video?.pause();
    this.#video = null;
    this.#callback = null;
  }
  #schedule(): void {
    if (this.#suspended || this.#timer !== null) return;
    this.#timer = window.setTimeout(() => {
      this.#timer = null;
      this.#detect();
      this.#schedule();
    }, 1000 / TRACKING_CONFIG.inferenceHz);
  }
  #detect(): void {
    if (
      this.#landmarker === null ||
      this.#video === null ||
      this.#callback === null ||
      this.#video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
    )
      return;
    const started = performance.now();
    const result = this.#landmarker.detectForVideo(this.#video, started);
    this.#pack(result);
    this.#callback({
      timestamp: started,
      inferenceMs: performance.now() - started,
      handCount: this.#hands.length,
      landmarks: this.#landmarks,
      worldLandmarks: this.#world,
      handedness: this.#hands,
      confidence: this.#confidence,
    });
  }
  #pack(result: HandLandmarkerResult): void {
    this.#hands.length = 0;
    this.#confidence.length = 0;
    this.#landmarks.fill(0);
    this.#world.fill(0);
    for (let hand = 0; hand < Math.min(result.landmarks.length, HAND_COUNT); hand++) {
      const offset = hand * LANDMARK_COMPONENTS;
      const category = result.handedness[hand]?.[0];
      this.#hands.push(category?.categoryName === 'Left' ? 'left' : 'right');
      this.#confidence.push(category?.score ?? 0);
      for (let i = 0; i < LANDMARK_COUNT; i++) {
        const p = result.landmarks[hand]?.[i];
        const w = result.worldLandmarks[hand]?.[i];
        const base = offset + i * 3;
        if (p !== undefined) {
          this.#landmarks[base] = p.x;
          this.#landmarks[base + 1] = p.y;
          this.#landmarks[base + 2] = p.z;
        }
        if (w !== undefined) {
          this.#world[base] = w.x;
          this.#world[base + 1] = w.y;
          this.#world[base + 2] = w.z;
        }
      }
    }
  }
}

import { LANDMARK_COUNT, TRACKING_CONFIG } from '../config/tracking.config';
import { POSES, buildHand, pose, withPinch, type PoseSpec } from '../gestures/fixtures';
import type { HandTrackingSource, TrackingSample } from '../perception/contracts';

/**
 * A hand that performs the demo by itself, for the performance gate (T-15.1).
 *
 * It implements the same interface as the camera-backed sources, so everything downstream —
 * reconstruction, recognition, intents, the grab — runs exactly as it does for a person. What it
 * leaves out is the webcam and MediaPipe.
 */
const LOOP_S = 60;

interface Step {
  /** Seconds into the loop at which this step starts. */
  readonly at: number;
  readonly name: string;
  readonly hand: PoseSpec | null;
  readonly pinching?: boolean;
}

const PINCH = pose({
  fingers: { index: 0.6, middle: 0.4, ring: 0.3, pinky: 0.3 },
  thumb: 1,
  thumbAngle: 0,
});

export const SCRIPT: readonly Step[] = [
  { at: 0, name: 'idle', hand: null },
  { at: 2, name: 'spawn', hand: POSES.openPalm },
  { at: 5, name: 'follow', hand: POSES.openPalm },
  { at: 20, name: 'engine', hand: POSES.thumbsUp },
  { at: 24, name: 'grab', hand: PINCH, pinching: true },
  { at: 42, name: 'lost', hand: null },
  { at: 46, name: 'reacquire', hand: POSES.openPalm },
];

export function stepAt(seconds: number): Step {
  const t = seconds % LOOP_S;
  return SCRIPT.findLast((step) => step.at <= t) ?? SCRIPT[0]!;
}

export class ScriptedHandSource implements HandTrackingSource {
  readonly kind = 'main' as const;
  #callback: ((sample: TrackingSample) => void) | null = null;
  #timer = 0;
  readonly #startedAt = performance.now();

  init(): Promise<void> {
    this.#timer = window.setInterval(() => {
      this.#emit();
    }, 1000 / TRACKING_CONFIG.inferenceHz);
    return Promise.resolve();
  }
  bind(): Promise<void> {
    return Promise.resolve();
  }
  onSample(callback: (sample: TrackingSample) => void): () => void {
    this.#callback = callback;
    return () => {
      this.#callback = null;
    };
  }
  suspend(): void {
    /* Keeps performing: a gate session measured in a background tab is invalid anyway. */
  }
  resume(): void {
    /* See `suspend`. */
  }
  dispose(): void {
    window.clearInterval(this.#timer);
    this.#callback = null;
  }

  #emit(): void {
    const timestamp = performance.now();
    const seconds = (timestamp - this.#startedAt) / 1000;
    const step = stepAt(seconds);
    const size = TRACKING_CONFIG.maxHands * LANDMARK_COUNT * 3;
    const landmarks = new Float32Array(size);
    const worldLandmarks = new Float32Array(size);

    if (step.hand !== null) {
      const roll = step.pinching === true ? Math.sin(seconds * 0.7) * 0.8 : 0;
      const hand = buildHand({ ...step.hand, handAngle: step.hand.handAngle + roll });
      if (step.pinching === true) withPinch(hand, 0.25);
      worldLandmarks.set(hand.worldLandmarks);
      landmarks.set(hand.landmarks);
      /* A slow figure of eight across the frame. */
      for (let i = 0; i < LANDMARK_COUNT * 3; i += 3) {
        landmarks[i] = (landmarks[i] ?? 0) + Math.sin(seconds * 0.9) * 0.14;
        landmarks[i + 1] = (landmarks[i + 1] ?? 0) + 0.2 + Math.sin(seconds * 1.8) * 0.06;
      }
    }

    this.#callback?.({
      timestamp,
      inferenceMs: 0,
      handCount: step.hand === null ? 0 : 1,
      landmarks,
      worldLandmarks,
      handedness: step.hand === null ? [] : ['right'],
      confidence: step.hand === null ? [] : [0.95],
    });
  }
}

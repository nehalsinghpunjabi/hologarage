import { LANDMARK_COUNT } from '../config/tracking.config';
import type { HandFrame, Handedness, TemporalPolicy } from '../types/tracking';
import { distance, readLandmark } from '../utils/vec3';
import type { TrackingSample } from './contracts';

const COMPONENTS = LANDMARK_COUNT * 3;
const scratchA = { x: 0, y: 0, z: 0 };
const scratchB = { x: 0, y: 0, z: 0 };
function frame(handedness: Handedness): HandFrame {
  return {
    handedness,
    present: false,
    confidence: 0,
    timestamp: 0,
    sampleAge: 0,
    landmarks: new Float32Array(COMPONENTS),
    worldLandmarks: new Float32Array(COMPONENTS),
    palmSpan: 0,
    palm: {
      origin: { x: 0, y: 0, z: 0 },
      normal: { x: 0, y: 0, z: 1 },
      forward: { x: 0, y: 1, z: 0 },
      right: { x: 1, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    },
  };
}

/** Two fixed samples allow smooth 60 Hz consumers without retaining worker-owned memory. */
export class SampleBuffer {
  readonly #previous = [new Float32Array(COMPONENTS), new Float32Array(COMPONENTS)];
  readonly #current = [new Float32Array(COMPONENTS), new Float32Array(COMPONENTS)];
  readonly #previousWorld = [new Float32Array(COMPONENTS), new Float32Array(COMPONENTS)];
  readonly #currentWorld = [new Float32Array(COMPONENTS), new Float32Array(COMPONENTS)];
  readonly #time = [0, 0];
  readonly #previousTime = [0, 0];
  readonly #confidence = [0, 0];
  readonly #present = [false, false];
  readonly frames = [frame('left'), frame('right')];
  push(sample: TrackingSample): void {
    for (let h = 0; h < 2; h++) {
      const found = sample.handedness.indexOf(h === 0 ? 'left' : 'right');
      if (found < 0) continue;
      this.#previous[h]!.set(this.#current[h]!);
      this.#previousWorld[h]!.set(this.#currentWorld[h]!);
      this.#previousTime[h] = this.#time[h]!;
      const offset = found * COMPONENTS;
      this.#current[h]!.set(sample.landmarks.subarray(offset, offset + COMPONENTS));
      this.#currentWorld[h]!.set(sample.worldLandmarks.subarray(offset, offset + COMPONENTS));
      this.#time[h] = sample.timestamp;
      this.#confidence[h] = sample.confidence[found] ?? 0;
      this.#present[h] = true;
    }
  }
  reconstruct(now: number, policy: TemporalPolicy = 'interpolate'): readonly HandFrame[] {
    for (let h = 0; h < 2; h++) {
      const out = this.frames[h]!;
      const currentTime = this.#time[h]!;
      if (!this.#present[h] || currentTime === 0) {
        out.present = false;
        continue;
      }
      const previousTime = this.#previousTime[h]!;
      const duration = Math.max(currentTime - previousTime, 1);
      const target = policy === 'interpolate' ? now - duration : now;
      const t = Math.max(
        0,
        Math.min(policy === 'extrapolate' ? 1.25 : 1, (target - previousTime) / duration),
      );
      for (let i = 0; i < COMPONENTS; i++) {
        out.landmarks[i] =
          this.#previous[h]![i]! + (this.#current[h]![i]! - this.#previous[h]![i]!) * t;
        out.worldLandmarks[i] =
          this.#previousWorld[h]![i]! +
          (this.#currentWorld[h]![i]! - this.#previousWorld[h]![i]!) * t;
      }
      out.present = true;
      out.confidence = this.#confidence[h]!;
      out.timestamp = target;
      out.sampleAge = now - currentTime;
      readLandmark(scratchA, out.worldLandmarks, 5);
      readLandmark(scratchB, out.worldLandmarks, 17);
      out.palmSpan = distance(scratchA, scratchB);
    }
    return this.frames;
  }
}

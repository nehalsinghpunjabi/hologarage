import { LANDMARK_COUNT, TRACKING_CONFIG } from '../config/tracking.config';
import type { HandFrame, Handedness, TemporalPolicy } from '../types/tracking';
import { distance, readLandmark } from '../utils/vec3';
import type { TrackingSample } from './contracts';

const COMPONENTS = LANDMARK_COUNT * 3;

/** In fractions of the frame. A hand further than this from where one was is a different hand. */
const EMPTY_SLOT_COST = 0.3;
const LABEL_COST = 0.05;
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
  readonly #time = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  readonly #previousTime = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  readonly #confidence = [0, 0];
  readonly #present = [false, false];
  readonly frames = [frame('left'), frame('right')];
  push(sample: TrackingSample): void {
    const swapped = this.#swapped(sample);
    for (let found = 0; found < Math.min(sample.handedness.length, 2); found++) {
      const h = (found === 0) === swapped ? 1 : 0;
      const offset = found * COMPONENTS;
      const landmarks = sample.landmarks.subarray(offset, offset + COMPONENTS);
      const world = sample.worldLandmarks.subarray(offset, offset + COMPONENTS);

      /* A hand that has just (re)appeared has no previous sample worth interpolating from: the
         buffer holds zeros, or wherever the hand was before it left. Seeding both ends starts it
         where it is, instead of sweeping it in from somewhere it is not. */
      if (sample.timestamp - this.#time[h]! > TRACKING_CONFIG.handExpiryMs) {
        this.#current[h]!.set(landmarks);
        this.#currentWorld[h]!.set(world);
        this.#time[h] = sample.timestamp - 1;
        this.frames[h]!.handedness = sample.handedness[found]!;
      }
      this.#previous[h]!.set(this.#current[h]!);
      this.#previousWorld[h]!.set(this.#currentWorld[h]!);
      this.#previousTime[h] = this.#time[h]!;
      this.#current[h]!.set(landmarks);
      this.#currentWorld[h]!.set(world);
      this.#time[h] = sample.timestamp;
      this.#confidence[h] = sample.confidence[found] ?? 0;
      this.#present[h] = true;
    }
  }
  /**
   * Whether the sample's first hand belongs in slot 1 rather than slot 0.
   *
   * Hands are followed by where they are, and the left/right label only breaks ties. Filing them by label
   * lost a hand whenever MediaPipe called both of them "left", and dropped whatever a hand was holding
   * whenever its label flickered.
   */
  #swapped(sample: TrackingSample): boolean {
    let straight = 0;
    let crossed = 0;
    for (let found = 0; found < Math.min(sample.handedness.length, 2); found++) {
      straight += this.#cost(sample, found, found);
      crossed += this.#cost(sample, found, 1 - found);
    }
    return crossed < straight;
  }

  #cost(sample: TrackingSample, found: number, slot: number): number {
    const mislabelled =
      sample.handedness[found] === (slot === 0 ? 'left' : 'right') ? 0 : LABEL_COST;
    if (sample.timestamp - this.#time[slot]! > TRACKING_CONFIG.handExpiryMs) {
      return EMPTY_SLOT_COST + mislabelled;
    }
    /* Landmark 0 is the wrist, the steadiest point on the hand. */
    const at = found * COMPONENTS;
    const last = this.#current[slot]!;
    return (
      Math.hypot(sample.landmarks[at]! - last[0]!, sample.landmarks[at + 1]! - last[1]!) +
      mislabelled
    );
  }
  reconstruct(now: number, policy: TemporalPolicy = 'interpolate'): readonly HandFrame[] {
    for (let h = 0; h < 2; h++) {
      const out = this.frames[h]!;
      const currentTime = this.#time[h]!;
      /* Presence expires. Nothing else ever cleared it, so a hand that left the frame — or a
         right hand misread as a left for one sample — stayed "present" forever, frozen in its last
         pose, and could hold a gesture or drag the vehicle to where it used to be. */
      if (now - currentTime > TRACKING_CONFIG.handExpiryMs) this.#present[h] = false;
      if (!this.#present[h]) {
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

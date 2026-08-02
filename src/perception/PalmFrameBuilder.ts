import { Landmark } from '../config/tracking.config';
import type { HandFrame } from '../types/tracking';
import { cross, normalize, readLandmark, sub } from '../utils/vec3';

const wrist = { x: 0, y: 0, z: 0 };
const index = { x: 0, y: 0, z: 0 };
const pinky = { x: 0, y: 0, z: 0 };
const middle = { x: 0, y: 0, z: 0 };
/** Converts metric landmarks into an orthonormal, handedness-corrected palm frame. */
export function buildPalmFrame(hand: HandFrame): void {
  if (!hand.present) return;
  readLandmark(wrist, hand.worldLandmarks, Landmark.Wrist);
  readLandmark(index, hand.worldLandmarks, Landmark.IndexMcp);
  readLandmark(pinky, hand.worldLandmarks, Landmark.PinkyMcp);
  readLandmark(middle, hand.worldLandmarks, Landmark.MiddleMcp);
  hand.palm.origin.x = (wrist.x + index.x + pinky.x + middle.x) / 4;
  hand.palm.origin.y = (wrist.y + index.y + pinky.y + middle.y) / 4;
  hand.palm.origin.z = (wrist.z + index.z + pinky.z + middle.z) / 4;
  sub(hand.palm.right, index, pinky);
  normalize(hand.palm.right, hand.palm.right);
  sub(hand.palm.forward, middle, wrist);
  normalize(hand.palm.forward, hand.palm.forward);
  cross(hand.palm.normal, hand.palm.right, hand.palm.forward);
  normalize(hand.palm.normal, hand.palm.normal);
  if (hand.handedness === 'left') {
    hand.palm.normal.x *= -1;
    hand.palm.normal.y *= -1;
    hand.palm.normal.z *= -1;
  }
  /* A quaternion is added in M7 when wrist roll consumes it; basis vectors are authoritative now. */
}

import { describe, expect, it } from 'vitest';
import { GESTURE_PARAMS } from '../config/gesture.config';
import { LANDMARK_COUNT, Landmark } from '../config/tracking.config';
import type { GestureId, GestureScore } from '../types/gesture';
import type { HandFrame, Handedness } from '../types/tracking';
import { distance, readLandmark } from '../utils/vec3';
import { activeGestureRegistry } from './GestureRegistry';
import { NEUTRAL_POSE, buildHand } from './fixtures';
import recorded from './recordedHands.json';

/**
 * The active gestures against landmarks MediaPipe produced from photographs of real hands.
 *
 * Synthetic fixtures test the arithmetic; they cannot test whether the arithmetic describes a hand.
 * These can, and it was these that showed a fist scoring as a thumbs-up and flat open palms being
 * rejected by a "faces the camera" gate.
 *
 * Source: the `hand_landmarker` test images MediaPipe publishes (thumb_up, fist, victory,
 * pointing_up, right_hands), each rotated ±30° and mirrored. Six photographs is a sanity check, not
 * a reliability figure — and there is no pinch among them.
 */
interface Recorded {
  readonly label: string;
  readonly handedness: string;
  /** World landmarks in millimetres, x y z per landmark. */
  readonly world: readonly number[];
  /** Thumb MCP and tip in image space, thousandths: the only image landmarks a recognizer reads. */
  readonly thumb: readonly number[];
}

function toFrame(entry: Recorded): HandFrame {
  const frame = buildHand({ ...NEUTRAL_POSE, handedness: entry.handedness as Handedness });
  for (let i = 0; i < LANDMARK_COUNT * 3; i++) {
    frame.worldLandmarks[i] = (entry.world[i] ?? 0) / 1000;
  }
  [Landmark.ThumbMcp, Landmark.ThumbTip].forEach((landmark, i) => {
    frame.landmarks[landmark * 3] = (entry.thumb[i * 2] ?? 0) / 1000;
    frame.landmarks[landmark * 3 + 1] = (entry.thumb[i * 2 + 1] ?? 0) / 1000;
  });
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 0, y: 0, z: 0 };
  readLandmark(a, frame.worldLandmarks, Landmark.IndexMcp);
  readLandmark(b, frame.worldLandmarks, Landmark.PinkyMcp);
  frame.palmSpan = distance(a, b);
  return frame;
}

const score: GestureScore = { confidence: 0, magnitude: 0 };

function fires(id: GestureId, frame: HandFrame): boolean {
  const recognizer = activeGestureRegistry.find((entry) => entry.id === id);
  recognizer?.evaluate(frame, score);
  return score.confidence >= GESTURE_PARAMS[id].detectionThreshold;
}

const competing = activeGestureRegistry.filter((entry) => entry.kind !== 'channel');

describe('active gestures on photographed hands', () => {
  for (const label of new Set(recorded.map((entry) => entry.label))) {
    const frames = recorded.filter((entry) => entry.label === label).map(toFrame);

    for (const { id } of competing) {
      const expected = id === label ? frames.length : 0;
      it(`${id} fires on ${String(expected)} of ${String(frames.length)} "${label}" hands`, () => {
        expect(frames.filter((frame) => fires(id, frame))).toHaveLength(expected);
      });
    }
  }
});

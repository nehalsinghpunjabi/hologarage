import { ACTIVE_GESTURES } from '../config/gesture.config';
import type { GestureId, GestureKind, GestureScore } from '../types/gesture';
import type { ReadonlyHandFrame } from '../types/tracking';
import {
  fist,
  openPalm,
  peace,
  pinch,
  point,
  threeFingers,
  thumbsUp,
  wristRoll,
} from './recognizers';
export interface GestureRecognizer {
  readonly id: GestureId;
  readonly kind: GestureKind;
  evaluate(hand: ReadonlyHandFrame, out: GestureScore): void;
}
/** Every recognizer this project implements, regardless of whether the current build scores it. */
export const gestureRegistry: readonly GestureRecognizer[] = [
  { id: 'openPalm', kind: 'discrete', evaluate: openPalm },
  { id: 'pinch', kind: 'continuous', evaluate: pinch },
  { id: 'fist', kind: 'discrete', evaluate: fist },
  { id: 'peace', kind: 'discrete', evaluate: peace },
  { id: 'threeFingers', kind: 'discrete', evaluate: threeFingers },
  { id: 'thumbsUp', kind: 'discrete', evaluate: thumbsUp },
  { id: 'point', kind: 'continuous', evaluate: point },
  /* A channel, not a competitor: wrist roll is orthogonal to hand shape and its confidence
     measures how well the angle can be read, which is near 1 for any hand facing the camera. */
  { id: 'wristRoll', kind: 'channel', evaluate: wristRoll },
];

/**
 * The subset this build evaluates, in `gestureRegistry` order.
 *
 * Filtering here rather than at each call site means every consumer — the system, the metrics
 * provider, the benchmarks — agrees on what is live, and an id added to `ACTIVE_GESTURES` that no
 * recognizer implements is silently dropped rather than crashing the frame loop.
 */
export const activeGestureRegistry: readonly GestureRecognizer[] = gestureRegistry.filter(
  (recognizer) => ACTIVE_GESTURES.includes(recognizer.id),
);

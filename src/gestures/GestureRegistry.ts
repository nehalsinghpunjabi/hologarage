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

import { describe, expect, it } from 'vitest';
import { LANDMARK_COUNT, TRACKING_CONFIG } from '../config/tracking.config';
import type { Handedness } from '../types/tracking';
import { SampleBuffer } from './SampleBuffer';
import type { TrackingSample } from './contracts';

function sample(timestamp: number, value: number, handedness: Handedness[]): TrackingSample {
  const landmarks = new Float32Array(LANDMARK_COUNT * 3 * 2).fill(value);
  return {
    timestamp,
    inferenceMs: 0,
    handCount: handedness.length,
    landmarks,
    worldLandmarks: landmarks.slice(),
    handedness,
    confidence: handedness.map(() => 0.9),
  };
}

const presence = (buffer: SampleBuffer, now: number) =>
  buffer.reconstruct(now).map((hand) => hand.present);

describe('SampleBuffer', () => {
  it('starts with no hands', () => {
    expect(presence(new SampleBuffer(), 1000)).toEqual([false, false]);
  });

  it('forgets a hand that stops being reported', () => {
    const buffer = new SampleBuffer();
    buffer.push(sample(1000, 0.5, ['right']));
    expect(presence(buffer, 1000 + TRACKING_CONFIG.handExpiryMs)).toEqual([false, true]);
    expect(presence(buffer, 1001 + TRACKING_CONFIG.handExpiryMs)).toEqual([false, false]);
  });

  it('does not keep a ghost when one sample calls the hand by the wrong name', () => {
    const buffer = new SampleBuffer();
    buffer.push(sample(1000, 0.5, ['left']));
    for (let t = 1033; t < 1400; t += 33) buffer.push(sample(t, 0.5, ['right']));
    /* Still one hand, and still the same one. */
    expect(presence(buffer, 1400)).toEqual([true, false]);
  });

  it('starts a new hand where it is, not sweeping in from the origin', () => {
    const buffer = new SampleBuffer();
    buffer.push(sample(1000, 0.5, ['right']));
    expect(buffer.reconstruct(1005)[1]!.landmarks[0]).toBeCloseTo(0.5, 5);
  });

  it('interpolates between the last two samples', () => {
    const buffer = new SampleBuffer();
    buffer.push(sample(1000, 0.4, ['right']));
    buffer.push(sample(1040, 0.6, ['right']));
    expect(buffer.reconstruct(1060)[1]!.landmarks[0]).toBeCloseTo(0.5, 5);
  });

  /** Two hands at different places in the frame. */
  function pair(timestamp: number, first: number, second: number, labels: Handedness[]) {
    const both = sample(timestamp, first, labels);
    both.landmarks.fill(second, LANDMARK_COUNT * 3);
    return both;
  }

  it('keeps both hands when they are given the same label', () => {
    const buffer = new SampleBuffer();
    buffer.push(pair(1000, 0.2, 0.8, ['left', 'left']));
    expect(presence(buffer, 1000)).toEqual([true, true]);
  });

  it('knows which hand is which when they are reported in the other order', () => {
    const buffer = new SampleBuffer();
    buffer.push(pair(1000, 0.2, 0.8, ['left', 'right']));
    buffer.push(pair(1033, 0.8, 0.2, ['left', 'right']));
    const [left, right] = buffer.reconstruct(1100);
    expect(left!.landmarks[0]).toBeCloseTo(0.2, 5);
    expect(right!.landmarks[0]).toBeCloseTo(0.8, 5);
  });
});

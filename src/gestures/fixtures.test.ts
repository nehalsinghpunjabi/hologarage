import { describe, expect, it } from 'vitest';
import { GESTURE_GEOMETRY } from '../config/gesture.config';
import { Landmark } from '../config/tracking.config';
import { POSES, blend, buildHand, mirrored, pose, withNoise, withPinch } from './fixtures';

/**
 * Calibration for the fixture builder.
 *
 * Every recognizer test is built on these fixtures, so if the builder is wrong, all of them are
 * wrong *and green*. These tests assert the round trip: a pose asking for extension 0.8 must
 * produce landmarks that measure back as 0.8 against the same configured thresholds the
 * recognizers use.
 */

/** Recomputes what `recognizers.extension()` will read, independently of the recognizer code. */
function measureExtension(frame: ReturnType<typeof buildHand>, mcp: number, tip: number): number {
  const p = frame.worldLandmarks;
  const distance =
    Math.hypot(
      (p[tip * 3] ?? 0) - (p[mcp * 3] ?? 0),
      (p[tip * 3 + 1] ?? 0) - (p[mcp * 3 + 1] ?? 0),
      (p[tip * 3 + 2] ?? 0) - (p[mcp * 3 + 2] ?? 0),
    ) / frame.palmSpan;
  const { fingerCurled, fingerExtended } = GESTURE_GEOMETRY;
  return (distance - fingerCurled) / (fingerExtended - fingerCurled);
}

describe('fixture builder calibration', () => {
  it('produces the finger extension the pose asked for', () => {
    for (const target of [0, 0.25, 0.5, 0.75, 1]) {
      const frame = buildHand(pose({ fingers: { index: target } }));
      expect(measureExtension(frame, Landmark.IndexMcp, Landmark.IndexTip)).toBeCloseTo(target, 6);
    }
  });

  it('produces the requested extension independently per finger', () => {
    const frame = buildHand(pose({ fingers: { index: 1, middle: 0.6, ring: 0.2, pinky: 0 } }));
    expect(measureExtension(frame, Landmark.IndexMcp, Landmark.IndexTip)).toBeCloseTo(1, 6);
    expect(measureExtension(frame, Landmark.MiddleMcp, Landmark.MiddleTip)).toBeCloseTo(0.6, 6);
    expect(measureExtension(frame, Landmark.RingMcp, Landmark.RingTip)).toBeCloseTo(0.2, 6);
    expect(measureExtension(frame, Landmark.PinkyMcp, Landmark.PinkyTip)).toBeCloseTo(0, 6);
  });

  it('keeps extension exact regardless of how far fingers are fanned', () => {
    /* The tip is placed along a unit direction, so spread must not disturb MCP-to-tip distance.
       Getting this wrong would couple two independent pose axes. */
    for (const spread of [0, 0.5, 1]) {
      const frame = buildHand(pose({ fingers: { index: 0.8 }, spread }));
      expect(measureExtension(frame, Landmark.IndexMcp, Landmark.IndexTip)).toBeCloseTo(0.8, 6);
    }
  });

  it('produces the requested fingertip spread', () => {
    const frame = buildHand(POSES.openPalm);
    const p = frame.worldLandmarks;
    const gap = (a: number, b: number): number =>
      Math.hypot((p[a * 3] ?? 0) - (p[b * 3] ?? 0), (p[a * 3 + 1] ?? 0) - (p[b * 3 + 1] ?? 0)) /
      frame.palmSpan;
    const mean =
      (gap(Landmark.IndexTip, Landmark.MiddleTip) +
        gap(Landmark.MiddleTip, Landmark.RingTip) +
        gap(Landmark.RingTip, Landmark.PinkyTip)) /
      3;
    expect(mean).toBeGreaterThanOrEqual(GESTURE_GEOMETRY.openPalmSpread);
  });

  it('inverts y in image space, matching the camera convention', () => {
    /* Thumb verticality is read in image space; if this convention were flipped, a thumbs-up
       would measure as pointing down. */
    const frame = buildHand(POSES.thumbsUp);
    const tipY = frame.landmarks[Landmark.ThumbTip * 3 + 1] ?? 0;
    const mcpY = frame.landmarks[Landmark.ThumbMcp * 3 + 1] ?? 0;
    expect(tipY).toBeLessThan(mcpY);
  });

  it('sets pinch distance exactly', () => {
    const frame = withPinch(buildHand(POSES.pinchOpen), 0.3);
    const p = frame.worldLandmarks;
    const distance =
      Math.hypot(
        (p[Landmark.ThumbTip * 3] ?? 0) - (p[Landmark.IndexTip * 3] ?? 0),
        (p[Landmark.ThumbTip * 3 + 1] ?? 0) - (p[Landmark.IndexTip * 3 + 1] ?? 0),
        (p[Landmark.ThumbTip * 3 + 2] ?? 0) - (p[Landmark.IndexTip * 3 + 2] ?? 0),
      ) / frame.palmSpan;
    expect(distance).toBeCloseTo(0.3, 6);
  });

  it('mirrors geometry for the left hand without changing measured extension', () => {
    const right = buildHand(POSES.peace);
    const left = buildHand(mirrored(POSES.peace));

    expect(left.handedness).toBe('left');
    expect(left.worldLandmarks[Landmark.IndexMcp * 3]).toBeCloseTo(
      -(right.worldLandmarks[Landmark.IndexMcp * 3] ?? 0),
      6,
    );
    expect(measureExtension(left, Landmark.IndexMcp, Landmark.IndexTip)).toBeCloseTo(
      measureExtension(right, Landmark.IndexMcp, Landmark.IndexTip),
      6,
    );
  });

  it('blends poses linearly for transition fixtures', () => {
    const midpoint = blend(POSES.fist, POSES.openPalm, 0.5);
    expect(midpoint.fingers.index).toBeCloseTo(0.5, 6);
    expect(midpoint.thumb).toBeCloseTo(0.5, 6);
  });

  it('produces deterministic noise for a given seed', () => {
    const a = withNoise(buildHand(POSES.openPalm), 0.002, 42);
    const b = withNoise(buildHand(POSES.openPalm), 0.002, 42);
    expect(Array.from(a.worldLandmarks)).toEqual(Array.from(b.worldLandmarks));

    const c = withNoise(buildHand(POSES.openPalm), 0.002, 43);
    expect(Array.from(c.worldLandmarks)).not.toEqual(Array.from(a.worldLandmarks));
  });

  it('fills every landmark, leaving no zeroed joints', () => {
    const frame = buildHand(POSES.openPalm);
    /* The wrist is legitimately at the origin; everything else must have been written. */
    for (let i = 1; i < 21; i++) {
      const magnitude = Math.hypot(
        frame.worldLandmarks[i * 3] ?? 0,
        frame.worldLandmarks[i * 3 + 1] ?? 0,
      );
      expect(magnitude).toBeGreaterThan(0);
    }
  });
});

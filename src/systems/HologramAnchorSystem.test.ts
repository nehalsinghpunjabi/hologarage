import { Group } from 'three';
import { describe, expect, it } from 'vitest';
import { GRAB_CONFIG } from '../config/gesture.config';
import { VEHICLE_TRANSFORM } from '../config/vehicle.config';
import type { GestureId } from '../types/gesture';
import type { HandFrame } from '../types/tracking';
import { HologramAnchorSystem } from './HologramAnchorSystem';
import { createStage } from './stageProjection';
import { createVehicleNodes } from './vehicleNodes';

/**
 * Grab behaviour, exercised without a camera.
 *
 * Hand tracking cannot be tested here, but the grab's *logic* — when it takes hold, when it lets
 * go, and how wrist roll becomes vehicle yaw — is a pure function of two numbers per frame. These
 * are the failure modes that would be invisible in a webcam session until they annoyed someone:
 * a grab that chatters at the threshold, a car that spins a full turn when the wrist crosses ±π,
 * and a re-grab that snaps through everything that happened while the hand was free.
 */

function handFrame(): HandFrame {
  return {
    handedness: 'right',
    present: true,
    confidence: 0.9,
    timestamp: 0,
    sampleAge: 0,
    landmarks: new Float32Array(63),
    worldLandmarks: new Float32Array(63),
    palmSpan: 0.09,
    palm: {
      origin: { x: 0, y: 0, z: 0 },
      normal: { x: 0, y: 0, z: 1 },
      forward: { x: 0, y: 1, z: 0 },
      right: { x: 1, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    },
  };
}

/** A rig with a driveable orientation node, plus knobs for the two gesture readings. */
function harness() {
  const readings = { pinch: 0, roll: 0 };
  const nodes = createVehicleNodes();
  nodes.anchor = new Group();
  nodes.float = new Group();
  const orientation = new Group();
  nodes.orientation = orientation;

  const hand = handFrame();
  const evaluator = {
    confidenceOf: (id: GestureId) => (id === 'pinch' ? readings.pinch : 0),
    magnitudeOf: (id: GestureId) => (id === 'wristRoll' ? readings.roll : 0),
  };
  const hands = [hand, { ...handFrame(), present: false }];
  const system = new HologramAnchorSystem(
    { hands },
    nodes,
    { evaluatorFor: () => evaluator },
    createStage(),
  );
  orientation.rotation.y = VEHICLE_TRANSFORM.displayYaw;
  /** Yaw relative to the resting pose. */
  const yaw = (): number => orientation.rotation.y - VEHICLE_TRANSFORM.displayYaw;

  /* Enough frames for the damped yaw to settle near its target. */
  const run = (frames = 1) => {
    for (let i = 0; i < frames; i++) system.update(1 / 60, i / 60);
  };

  return { system, hands, readings, run, yaw };
}

describe('HologramAnchorSystem — pinch to grab', () => {
  it('takes hold above the engage threshold and not below it', () => {
    const { system, readings, run } = harness();

    readings.pinch = GRAB_CONFIG.engage - 0.05;
    run();
    expect(system.grabbing).toBe(false);

    readings.pinch = GRAB_CONFIG.engage + 0.05;
    run();
    expect(system.grabbing).toBe(true);
  });

  it('keeps hold between the release and engage thresholds', () => {
    /* The hysteresis gap. A single threshold would drop and re-take the vehicle several times a
       second while confidence hovered at the boundary — the grab would feel broken, not sensitive. */
    const { system, readings, run } = harness();

    readings.pinch = GRAB_CONFIG.engage + 0.05;
    run();
    readings.pinch = (GRAB_CONFIG.engage + GRAB_CONFIG.release) / 2;
    run();
    expect(system.grabbing).toBe(true);

    readings.pinch = GRAB_CONFIG.release - 0.05;
    run();
    expect(system.grabbing).toBe(false);
  });

  it('turns the vehicle in the direction the wrist rolls', () => {
    const { readings, run, yaw } = harness();

    readings.pinch = 1;
    readings.roll = 0;
    run();
    readings.roll = 0.5;
    run(40);

    expect(yaw()).toBeGreaterThan(0);
  });

  it('does not rotate while the vehicle is free', () => {
    const { readings, run, yaw } = harness();

    readings.pinch = 0;
    readings.roll = 0;
    run();
    readings.roll = 0.8;
    run(30);

    expect(yaw()).toBe(0);
  });

  it('finishes a turn after the pinch is released', () => {
    const { readings, run, yaw } = harness();
    readings.pinch = 1;
    run();
    readings.roll = 0.5;
    run();
    const atRelease = yaw();
    readings.pinch = 0;
    run(60);
    expect(yaw()).toBeGreaterThan(atRelease);
    expect(yaw()).toBeCloseTo(0.5 * GRAB_CONFIG.rotationGain, 2);
  });

  it('keeps the hand it started with when a more confident one appears', () => {
    const { system, hands, readings, run } = harness();
    readings.pinch = 1;
    run();
    hands[1] = { ...handFrame(), confidence: 0.99, handedness: 'left' };
    run();
    expect(system.followedHand).toBe(0);
    hands[0]!.present = false;
    run();
    expect(system.followedHand).toBe(1);
  });

  it('ignores the atan2 wrap instead of spinning a full turn', () => {
    /* Wrist roll is an angle from `atan2`, so it jumps by ~2π when the hand crosses ±π. Taken as
       a delta that is a full rotation in a single frame. */
    const { readings, run, yaw } = harness();

    readings.pinch = 1;
    readings.roll = Math.PI - 0.05;
    run();
    readings.roll = -Math.PI + 0.05;
    run(40);

    /* 0.1 rad across the seam is a real 0.1 rad turn, not a discarded one. */
    expect(yaw()).toBeCloseTo(0.1 * GRAB_CONFIG.rotationGain, 2);
  });

  it('does not apply roll that happened while the hand was free', () => {
    /* Release, turn the wrist, grab again: the car must stay where it was left rather than
       snapping through the angle accumulated in between. */
    const { readings, run, yaw } = harness();

    readings.pinch = 1;
    readings.roll = 0;
    run(20);
    const held = yaw();

    readings.pinch = 0;
    run();
    readings.roll = 1.0;
    run(10);

    readings.pinch = 1;
    run(20);

    expect(yaw()).toBeCloseTo(held, 5);
  });
});

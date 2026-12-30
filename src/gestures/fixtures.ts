import { GESTURE_GEOMETRY } from '../config/gesture.config';
import { LANDMARK_COUNT, Landmark } from '../config/tracking.config';
import type { HandFrame, Handedness } from '../types/tracking';

/**
 * Synthetic landmark fixtures (T-7.9).
 *
 * ## Why poses are generated, not hard-coded
 *
 * A fixture written as 63 literal floats is unreadable and unmaintainable: nobody can tell
 * whether it represents a peace sign, and changing one threshold means recomputing every array
 * by hand. These fixtures are generated from **semantic pose parameters** — per-finger extension
 * in [0,1], spread, thumb direction, palm orientation — so a test reads as the gesture it means
 * and a borderline case is expressed as `{ index: 0.72 }` rather than a magic coordinate.
 *
 * ## The builder is calibrated against the config, and verified
 *
 * Distances are derived from `GESTURE_GEOMETRY`, so `extension: 1` produces a finger whose
 * MCP-to-tip distance sits exactly at `fingerExtended`, and the recognizer's `extension()` reads
 * back the value the pose asked for. `fixtures.test.ts` asserts that round trip. Without it,
 * fixtures would silently encode the author's arithmetic errors and every recognizer test built
 * on them would be measuring the wrong thing.
 *
 * ## Not a substitute for recorded hands
 *
 * These are geometrically plausible, not real. They exercise recognizer *logic* — thresholds,
 * discrimination, invariance, noise tolerance — deterministically and without hardware. Real
 * recorded landmarks remain required for threshold tuning against actual human hands, and that
 * is tracked as a hardware blocker.
 */

/** A hand at rest, in metres. Index MCP to pinky MCP defines the palm span. */
const PALM_SPAN = 0.082;
const PALM_LENGTH = 0.075;

/** Lateral MCP offsets, index positive through pinky negative. */
const MCP_X = {
  index: PALM_SPAN / 2,
  middle: PALM_SPAN / 6,
  ring: -PALM_SPAN / 6,
  pinky: -PALM_SPAN / 2,
} as const;

export type FingerName = 'index' | 'middle' | 'ring' | 'pinky';

export interface PoseSpec {
  /** Per-finger extension: 0 fully curled, 1 fully extended. */
  readonly fingers: Readonly<Record<FingerName, number>>;
  /** Thumb extension, 0 folded across the palm to 1 fully out. */
  readonly thumb: number;
  /**
   * Thumb direction in the image plane, radians. `Math.PI / 2` points straight up, which is what
   * a thumbs-up needs; `0` points sideways.
   */
  readonly thumbAngle: number;
  /**
   * Rotation of the whole hand in the image plane, radians. The thumb direction is absolute, so a
   * thumbs-up is a hand turned on its side with the thumb still pointing up — as in life.
   */
  readonly handAngle: number;
  /** How far the fingers fan apart. 0 held together, 1 fully spread. */
  readonly spread: number;
  /** Palm orientation: 1 flat-on to the camera, 0 edge-on. */
  readonly facing: number;
  /** Wrist roll about the view axis, radians. Rotates the palm's right axis. */
  readonly roll: number;
  readonly handedness: Handedness;
  /** Detection confidence carried on the frame. */
  readonly confidence: number;
}

export const NEUTRAL_POSE: PoseSpec = {
  fingers: { index: 0.5, middle: 0.5, ring: 0.5, pinky: 0.5 },
  thumb: 0.5,
  thumbAngle: Math.PI / 4,
  handAngle: 0,
  spread: 0.5,
  facing: 1,
  roll: 0,
  handedness: 'right',
  confidence: 0.95,
};

/** Overrides for `pose()`. `fingers` is partial so a test can name only the digit it cares about. */
export type PoseOverrides = Partial<Omit<PoseSpec, 'fingers'>> & {
  readonly fingers?: Partial<Record<FingerName, number>>;
};

export function pose(overrides: PoseOverrides = {}): PoseSpec {
  return {
    ...NEUTRAL_POSE,
    ...overrides,
    fingers: { ...NEUTRAL_POSE.fingers, ...overrides.fingers },
  };
}

/** Deterministic PRNG so a noisy fixture is reproducible across runs and machines. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** MCP-to-tip distance that makes `extension()` read back exactly `t`. */
function fingerDistance(t: number): number {
  const { fingerCurled, fingerExtended } = GESTURE_GEOMETRY;
  return PALM_SPAN * (fingerCurled + t * (fingerExtended - fingerCurled));
}

function thumbDistance(t: number): number {
  const { thumbCurled, thumbExtended } = GESTURE_GEOMETRY;
  return PALM_SPAN * (thumbCurled + t * (thumbExtended - thumbCurled));
}

/**
 * Lateral multiplier applied to fingertip x, chosen so the mean adjacent-tip gap reads back as
 * `spread × openPalmSpread`.
 *
 * Adjacent MCPs sit `PALM_SPAN / 3` apart — well under `openPalmSpread` — so fingers must splay
 * outward before an open palm registers. Scaling tip x by `K` scales every adjacent gap by `K`,
 * so `K = 3 × openPalmSpread × spread` solves it exactly rather than by tuning.
 */
function fanFor(spread: number): number {
  return 3 * GESTURE_GEOMETRY.openPalmSpread * spread;
}

function write(target: Float32Array, index: number, x: number, y: number, z: number): void {
  target[index * 3] = x;
  target[index * 3 + 1] = y;
  target[index * 3 + 2] = z;
}

const FINGER_LANDMARKS: Readonly<Record<FingerName, { mcp: number; tip: number }>> = {
  index: { mcp: Landmark.IndexMcp, tip: Landmark.IndexTip },
  middle: { mcp: Landmark.MiddleMcp, tip: Landmark.MiddleTip },
  ring: { mcp: Landmark.RingMcp, tip: Landmark.RingTip },
  pinky: { mcp: Landmark.PinkyMcp, tip: Landmark.PinkyTip },
};

/**
 * Builds a complete hand frame from a pose.
 *
 * World landmarks carry the metric geometry every recognizer measures. Image landmarks mirror
 * them into normalized screen space with **y inverted**, because image y grows downward — the
 * one place the recognizers read image space (thumb verticality) depends on that convention.
 */
export function buildHand(spec: PoseSpec = NEUTRAL_POSE): HandFrame {
  const world = new Float32Array(LANDMARK_COUNT * 3);
  const image = new Float32Array(LANDMARK_COUNT * 3);

  write(world, Landmark.Wrist, 0, 0, 0);

  const fan = fanFor(spec.spread);
  const mirror = spec.handedness === 'left' ? -1 : 1;

  for (const name of Object.keys(FINGER_LANDMARKS) as FingerName[]) {
    const { mcp, tip } = FINGER_LANDMARKS[name];
    const mcpX = MCP_X[name] * mirror;
    write(world, mcp, mcpX, PALM_LENGTH, 0);

    /* Tip x is placed to hit the requested spread; tip y is then solved from Pythagoras so the
       MCP-to-tip distance is exactly what the extension parameter asked for. Spread and
       extension therefore stay independent, which `fixtures.test.ts` asserts. */
    const distance = fingerDistance(spec.fingers[name]);
    const tipX = mcpX * fan;
    const lateral = tipX - mcpX;
    const vertical = Math.sqrt(Math.max(distance * distance - lateral * lateral, 0));
    write(world, tip, tipX, PALM_LENGTH + vertical, 0);
  }

  /* Thumb: MCP inboard of the index, tip projected along the requested image-plane angle. */
  const thumbMcpX = MCP_X.index * 0.75 * mirror;
  const thumbMcpY = PALM_LENGTH * 0.45;
  write(world, Landmark.ThumbMcp, thumbMcpX, thumbMcpY, 0);
  rotateInPlane(world, spec.handAngle * mirror);
  const thumbLength = thumbDistance(spec.thumb);
  write(
    world,
    Landmark.ThumbTip,
    (world[Landmark.ThumbMcp * 3] ?? 0) + Math.cos(spec.thumbAngle) * thumbLength * mirror,
    (world[Landmark.ThumbMcp * 3 + 1] ?? 0) + Math.sin(spec.thumbAngle) * thumbLength,
    0,
  );

  /* Remaining joints are interpolated so the frame is complete; no recognizer reads them today,
     but a partially-filled buffer would be misleading to anyone inspecting a fixture. */
  fillIntermediateJoints(world);

  for (let i = 0; i < LANDMARK_COUNT * 3; i += 3) {
    image[i] = 0.5 + (world[i] ?? 0) * 2;
    /* Image y grows downward. */
    image[i + 1] = 0.5 - (world[i + 1] ?? 0) * 2;
    image[i + 2] = world[i + 2] ?? 0;
  }

  const frame: HandFrame = {
    handedness: spec.handedness,
    present: true,
    confidence: spec.confidence,
    timestamp: 0,
    sampleAge: 0,
    landmarks: image,
    worldLandmarks: world,
    palmSpan: PALM_SPAN,
    palm: {
      origin: { x: 0, y: PALM_LENGTH / 2, z: 0 },
      /* Roll rotates the palm's right axis in the image plane — what `wristRoll` measures. */
      right: { x: Math.cos(spec.roll) * mirror, y: Math.sin(spec.roll), z: 0 },
      forward: { x: 0, y: 1, z: 0 },
      normal: { x: 0, y: 0, z: spec.facing },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    },
  };

  return frame;
}

/** Rotates every landmark written so far about the wrist, which sits at the origin. */
function rotateInPlane(world: Float32Array, angle: number): void {
  if (angle === 0) return;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let i = 0; i < world.length; i += 3) {
    const x = world[i] ?? 0;
    const y = world[i + 1] ?? 0;
    world[i] = x * cos - y * sin;
    world[i + 1] = x * sin + y * cos;
  }
}

function fillIntermediateJoints(world: Float32Array): void {
  const lerpInto = (from: number, to: number, at: number, t: number): void => {
    const fx = world[from * 3] ?? 0;
    const fy = world[from * 3 + 1] ?? 0;
    const tx = world[to * 3] ?? 0;
    const ty = world[to * 3 + 1] ?? 0;
    write(world, at, fx + (tx - fx) * t, fy + (ty - fy) * t, 0);
  };

  lerpInto(Landmark.Wrist, Landmark.ThumbMcp, Landmark.ThumbCmc, 0.5);
  lerpInto(Landmark.ThumbMcp, Landmark.ThumbTip, Landmark.ThumbIp, 0.6);

  const chains: [number, number, number, number][] = [
    [Landmark.IndexMcp, Landmark.IndexPip, Landmark.IndexDip, Landmark.IndexTip],
    [Landmark.MiddleMcp, Landmark.MiddlePip, Landmark.MiddleDip, Landmark.MiddleTip],
    [Landmark.RingMcp, Landmark.RingPip, Landmark.RingDip, Landmark.RingTip],
    [Landmark.PinkyMcp, Landmark.PinkyPip, Landmark.PinkyDip, Landmark.PinkyTip],
  ];
  for (const [mcp, pip, dip, tip] of chains) {
    lerpInto(mcp, tip, pip, 0.4);
    lerpInto(mcp, tip, dip, 0.7);
  }
}

/* --- Canonical poses ------------------------------------------------------------------- */

export const POSES = {
  openPalm: pose({
    fingers: { index: 1, middle: 1, ring: 1, pinky: 1 },
    thumb: 1,
    spread: 1,
    facing: 1,
  }),
  fist: pose({
    fingers: { index: 0, middle: 0, ring: 0, pinky: 0 },
    thumb: 0,
    spread: 0.2,
  }),
  thumbsUp: pose({
    fingers: { index: 0, middle: 0, ring: 0, pinky: 0 },
    thumb: 1,
    thumbAngle: Math.PI / 2,
    handAngle: Math.PI / 2,
    spread: 0.2,
  }),
  peace: pose({
    fingers: { index: 1, middle: 1, ring: 0, pinky: 0 },
    thumb: 0.2,
    spread: 1,
  }),
  threeFingers: pose({
    fingers: { index: 1, middle: 1, ring: 1, pinky: 0 },
    thumb: 0.2,
    spread: 1,
  }),
  point: pose({
    fingers: { index: 1, middle: 0, ring: 0, pinky: 0 },
    thumb: 0.3,
    spread: 0.4,
  }),
  /** Pinch is defined by thumb-tip to index-tip distance, set directly by `withPinch`. */
  pinchOpen: pose({
    fingers: { index: 1, middle: 0.5, ring: 0.5, pinky: 0.5 },
    thumb: 1,
    thumbAngle: 0,
  }),
} as const satisfies Record<string, PoseSpec>;

/* --- Fixture mutators ------------------------------------------------------------------ */

/**
 * Adds bounded Gaussian-ish jitter to every landmark.
 *
 * `metres` is the standard deviation. MediaPipe landmark noise on a good webcam sits in the low
 * millimetres, so 0.002 is realistic and 0.006 is a stress case.
 */
export function withNoise(frame: HandFrame, metres: number, seed = 1): HandFrame {
  const random = mulberry32(seed);
  for (let i = 0; i < frame.worldLandmarks.length; i++) {
    /* Sum of two uniforms approximates a normal closely enough for a jitter fixture. */
    const jitter = (random() + random() - 1) * metres;
    frame.worldLandmarks[i] = (frame.worldLandmarks[i] ?? 0) + jitter;
    frame.landmarks[i] = (frame.landmarks[i] ?? 0) + jitter * 2;
  }
  return frame;
}

/**
 * Simulates partial occlusion of one finger.
 *
 * MediaPipe still emits a full landmark set when a digit is hidden, but the hidden points drift
 * toward the palm and overall confidence drops — the failure mode that matters is a recognizer
 * confidently reporting a gesture from landmarks the model was guessing at.
 */
export function withOccludedFinger(frame: HandFrame, finger: FingerName, amount = 0.7): HandFrame {
  const { mcp, tip } = FINGER_LANDMARKS[finger];
  for (const joint of [tip, mcp + 1, mcp + 2]) {
    const base = joint * 3;
    const mcpBase = mcp * 3;
    for (let axis = 0; axis < 3; axis++) {
      const from = frame.worldLandmarks[base + axis] ?? 0;
      const toward = frame.worldLandmarks[mcpBase + axis] ?? 0;
      frame.worldLandmarks[base + axis] = from + (toward - from) * amount;
    }
  }
  return frame;
}

/** Sets thumb-tip to index-tip distance directly, in palm spans, for pinch fixtures. */
export function withPinch(frame: HandFrame, palmSpans: number): HandFrame {
  const index = Landmark.IndexTip * 3;
  const thumb = Landmark.ThumbTip * 3;
  const target = palmSpans * PALM_SPAN;
  frame.worldLandmarks[thumb] = (frame.worldLandmarks[index] ?? 0) + target;
  frame.worldLandmarks[thumb + 1] = frame.worldLandmarks[index + 1] ?? 0;
  frame.worldLandmarks[thumb + 2] = frame.worldLandmarks[index + 2] ?? 0;
  return frame;
}

/** Linearly interpolates two poses — the basis for transition and rapid-motion fixtures. */
export function blend(from: PoseSpec, to: PoseSpec, t: number): PoseSpec {
  const mix = (a: number, b: number): number => a + (b - a) * t;
  return {
    fingers: {
      index: mix(from.fingers.index, to.fingers.index),
      middle: mix(from.fingers.middle, to.fingers.middle),
      ring: mix(from.fingers.ring, to.fingers.ring),
      pinky: mix(from.fingers.pinky, to.fingers.pinky),
    },
    thumb: mix(from.thumb, to.thumb),
    thumbAngle: mix(from.thumbAngle, to.thumbAngle),
    handAngle: mix(from.handAngle, to.handAngle),
    spread: mix(from.spread, to.spread),
    facing: mix(from.facing, to.facing),
    roll: mix(from.roll, to.roll),
    handedness: to.handedness,
    confidence: mix(from.confidence, to.confidence),
  };
}

/** The same pose on the other hand. Every recognizer must be handedness-invariant. */
export function mirrored(spec: PoseSpec): PoseSpec {
  return {
    ...spec,
    handedness: spec.handedness === 'right' ? 'left' : 'right',
  };
}

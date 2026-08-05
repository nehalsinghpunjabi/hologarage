import { Vector3 } from 'three';
import { damp } from '../animations/damp';
import { INTERACTION_PLANE, SPATIAL_CONFIG } from '../config/spatial.config';
import { Landmark, TRACKING_CONFIG } from '../config/tracking.config';
import type { HandFrame } from '../types/tracking';
import type { FrameSystem } from '../types/system';
import type { Seconds } from '../types/units';
import type { VehicleNodes } from './vehicleNodes';

/** Anything supplying reconstructed hands — in practice `TrackingRuntime`. */
export interface HandProvider {
  readonly hands: readonly HandFrame[];
}

/** Landmarks whose mean is a stable palm centre; all four are rigid relative to each other. */
const PALM_LANDMARKS = [
  Landmark.Wrist,
  Landmark.IndexMcp,
  Landmark.MiddleMcp,
  Landmark.PinkyMcp,
] as const;

/**
 * Projects a hand's normalized image position onto the interaction plane (FR-SPC-3).
 *
 * Exported because the selection ray needs the same mapping — a pointer that used different
 * screen-to-world maths from the hologram would aim somewhere the user is not pointing.
 */
export function projectPalmToScene(hand: HandFrame, out: Vector3): Vector3 {
  let x = 0;
  let y = 0;
  for (const landmark of PALM_LANDMARKS) {
    x += hand.landmarks[landmark * 3] ?? 0;
    y += hand.landmarks[landmark * 3 + 1] ?? 0;
  }
  x /= PALM_LANDMARKS.length;
  y /= PALM_LANDMARKS.length;
  return projectImageToScene(x, y, out);
}

/** Maps a normalized image coordinate to a point on the interaction plane. */
export function projectImageToScene(imageX: number, imageY: number, out: Vector3): Vector3 {
  const centred = INTERACTION_PLANE.mirrorX ? 0.5 - imageX : imageX - 0.5;
  out.x = centred * INTERACTION_PLANE.width;
  /* Image y grows downward, so the frame's top is the highest world point. */
  out.y = INTERACTION_PLANE.baseHeight + (1 - imageY) * INTERACTION_PLANE.height;
  out.z = INTERACTION_PLANE.depth;
  return out;
}

/**
 * Places the hologram above the palm and keeps it alive when the hand goes (FR-SPC-5, FR-TRK-4).
 *
 * ## Why the offset is metric and not a guess
 *
 * The vehicle floats 0.175 m along the palm normal. That number means something only because
 * `HandFrame.palm` is derived from MediaPipe **world** landmarks in metres — the whole reason the
 * spatial model in spec §6 exists. With normalized image coordinates the gap would visibly grow
 * and shrink as the user leaned toward the camera.
 *
 * ## Damping, not snapping
 *
 * The anchor eases toward its target rather than being assigned. Even with One Euro filtering
 * upstream and interpolated reconstruction, raw palm motion carries enough residual jitter to
 * read as buzzing on an object held at arm's length. Damping is frame-rate independent, so this
 * feels identical at 60 and 144 Hz.
 *
 * ## Losing the hand is a pause, not a reset
 *
 * On tracking loss the anchor eases to a neutral hover instead of vanishing, and no state is
 * cleared. Re-acquisition blends back rather than snapping (FR-CTX-3).
 */
export class HologramAnchorSystem implements FrameSystem {
  readonly id = 'manipulation' as const;

  readonly #hands: HandProvider;
  readonly #nodes: VehicleNodes;

  /* Pre-allocated: this runs every frame and must not produce garbage (NFR-PRF-2). */
  readonly #target = new Vector3();
  readonly #neutral = new Vector3(0, SPATIAL_CONFIG.neutralHoverHeight, 0);
  #tracked = false;
  #sinceLost: Seconds = 0;
  #floatPhase: Seconds = 0;

  constructor(hands: HandProvider, nodes: VehicleNodes) {
    this.#hands = hands;
    this.#nodes = nodes;
  }

  get tracking(): boolean {
    return this.#tracked;
  }

  update(delta: Seconds, elapsed: Seconds): void {
    const anchor = this.#nodes.anchor;
    if (anchor === null) return;

    const hand = this.#dominantHand();

    if (hand !== null) {
      this.#tracked = true;
      this.#sinceLost = 0;
      projectPalmToScene(hand, this.#target);
      /* The offset direction comes from the palm normal, whose axes are image-aligned, so
         "above the palm" tracks wrist roll rather than being a fixed up-vector. */
      const { normal } = hand.palm;
      const offset = SPATIAL_CONFIG.hologramOffset;
      this.#target.x += normal.x * offset;
      this.#target.y += normal.y * offset;
      this.#target.z += normal.z * offset;
    } else {
      this.#sinceLost += delta;
      /* Inside the grace window the last target is held, so a dropped frame does not send the
         vehicle drifting away and back (FR-TRK-4). */
      if (this.#sinceLost * 1000 > TRACKING_CONFIG.lossGraceMs) {
        this.#tracked = false;
        this.#target.copy(this.#neutral);
      }
    }

    /* Reacquisition blends over roughly the configured window rather than snapping. */
    const lambda = this.#tracked ? 9 : 1000 / TRACKING_CONFIG.reacquireBlendMs;
    anchor.position.x = damp(anchor.position.x, this.#target.x, lambda, delta);
    anchor.position.y = damp(anchor.position.y, this.#target.y, lambda, delta);
    anchor.position.z = damp(anchor.position.z, this.#target.z, lambda, delta);

    this.#applyIdleFloat(delta, elapsed);
  }

  /**
   * The idle bob (FR-SPN-5).
   *
   * Amplitude is 8 mm over a 4.2 s period — perceptible as "alive", never as bobbing. The phase
   * advances on its own accumulator rather than reading `elapsed` directly, so the motion stays
   * continuous across a tracking loss instead of jumping.
   */
  #applyIdleFloat(delta: Seconds, _elapsed: Seconds): void {
    const float = this.#nodes.float;
    if (float === null) return;

    this.#floatPhase += delta;
    const period = SPATIAL_CONFIG.idleFloatPeriodMs / 1000;
    const phase = (this.#floatPhase / period) * Math.PI * 2;
    float.position.y = Math.sin(phase) * SPATIAL_CONFIG.idleFloatAmplitude;
  }

  #dominantHand(): HandFrame | null {
    const hands = this.#hands.hands;
    let best: HandFrame | null = null;
    for (let i = 0; i < hands.length; i++) {
      const hand = hands[i]!;
      if (!hand.present) continue;
      if (best === null || hand.confidence > best.confidence) best = hand;
    }
    return best;
  }
}

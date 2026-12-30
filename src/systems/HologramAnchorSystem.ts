import { Vector3 } from 'three';
import { damp } from '../animations/damp';
import { GRAB_CONFIG } from '../config/gesture.config';
import { SPATIAL_CONFIG } from '../config/spatial.config';
import { Landmark, TRACKING_CONFIG } from '../config/tracking.config';
import { VEHICLE_TRANSFORM } from '../config/vehicle.config';
import type { GestureId } from '../types/gesture';
import type { HandFrame } from '../types/tracking';
import type { FrameSystem } from '../types/system';
import type { Seconds } from '../types/units';
import { clampToView, projectImageToScene, type Stage } from './stageProjection';
import type { VehicleNodes } from './vehicleNodes';

/** Anything supplying reconstructed hands — in practice `TrackingRuntime`. */
export interface HandProvider {
  readonly hands: readonly HandFrame[];
}

/**
 * Per-hand gesture readings — in practice `GestureSystem`.
 *
 * Narrowed to the two lookups the grab needs rather than taking the system itself, so this stays
 * testable with an object literal and cannot quietly grow a dependency on gesture internals.
 */
export interface GraspSource {
  evaluatorFor(index: number): {
    confidenceOf(id: GestureId): number;
    magnitudeOf(id: GestureId): number;
  };
}

/** Landmarks whose mean is a stable palm centre; all four are rigid relative to each other. */
const PALM_LANDMARKS = [
  Landmark.Wrist,
  Landmark.IndexMcp,
  Landmark.MiddleMcp,
  Landmark.PinkyMcp,
] as const;

/** The scene point drawn over the centre of the palm (FR-SPC-3). */
function projectPalmToScene(stage: Stage, hand: HandFrame, out: Vector3): Vector3 {
  let x = 0;
  let y = 0;
  for (const landmark of PALM_LANDMARKS) {
    x += hand.landmarks[landmark * 3] ?? 0;
    y += hand.landmarks[landmark * 3 + 1] ?? 0;
  }
  return projectImageToScene(stage, x / PALM_LANDMARKS.length, y / PALM_LANDMARKS.length, out);
}

/**
 * Places the hologram above the palm and keeps it alive when the hand goes (FR-SPC-5, FR-TRK-4).
 *
 * ## Why the offset is metric and not a guess
 *
 * The vehicle floats 0.175 m above the palm. That number means something only because the spatial
 * model in spec §6 is metric throughout — with normalized image coordinates the gap would visibly
 * grow and shrink as the user leaned toward the camera.
 *
 * The offset is a **fixed direction**, not the palm normal. Steering it by the normal swung the
 * vehicle in an arc around the hand whenever the wrist turned, so keeping it still demanded a
 * precise palm pose — the opposite of what this interaction wants. Wrist roll turns the car
 * during a grab, which is where rotation belongs; the resting position stays where it is put.
 *
 * ## Following, and holding
 *
 * Untouched, the vehicle trails the hand loosely: it accompanies the user rather than being
 * welded to them, so an imperfect pose reads as natural motion instead of tracking failure. A
 * pinch tightens the follow and hands over rotation, and that is the entire manipulation model —
 * no selection state, no per-part modes.
 *
 * ## Damping, not snapping
 *
 * The anchor eases toward its target rather than being assigned. Even interpolated between samples,
 * raw palm motion carries enough jitter to read as buzzing on an object held at arm's length. Damping
 * is frame-rate independent, so this feels identical at 60 and 144 Hz.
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
  readonly #stage: Stage;

  /* Pre-allocated: this runs every frame and must not produce garbage (NFR-PRF-2). */
  readonly #target = new Vector3();
  readonly #neutral = new Vector3(0, SPATIAL_CONFIG.neutralHoverHeight, 0);
  #tracked = false;
  #sinceLost: Seconds = 0;
  #floatPhase: Seconds = 0;

  /* Grab state. `#targetYaw` accumulates across grabs so the car keeps the angle it was left at. */
  readonly #gestures: GraspSource;
  #dominantIndex = -1;
  #grabbing = false;
  #hasRoll = false;
  #lastRoll = 0;
  #targetYaw: number = VEHICLE_TRANSFORM.displayYaw;

  constructor(hands: HandProvider, nodes: VehicleNodes, gestures: GraspSource, stage: Stage) {
    this.#hands = hands;
    this.#nodes = nodes;
    this.#gestures = gestures;
    this.#stage = stage;
  }

  get tracking(): boolean {
    return this.#tracked;
  }

  /** Index of the hand the vehicle is following, or -1. */
  get followedHand(): number {
    return this.#dominantIndex;
  }

  /** Whether the vehicle is currently held. */
  get grabbing(): boolean {
    return this.#grabbing;
  }

  update(delta: Seconds, elapsed: Seconds): void {
    const anchor = this.#nodes.anchor;
    if (anchor === null) return;

    const hand = this.#dominantHand();

    if (hand !== null) {
      this.#tracked = true;
      this.#sinceLost = 0;
      projectPalmToScene(this.#stage, hand, this.#target);
      /**
       * A **fixed** offset — straight up, toward the viewer — not one steered by the palm normal.
       *
       * Following the normal meant the vehicle swung in an arc around the hand as the wrist
       * turned, so holding it steady required holding a precise palm pose. That is the opposite
       * of the requirement: the offset should be a stable place the car sits relative to the
       * hand, and rotating the wrist should turn the *car*, not fling it sideways. Wrist roll now
       * drives yaw during a grab, where it belongs, and the resting position stays put.
       */
      this.#target.y += SPATIAL_CONFIG.hologramOffset;
      this.#target.z += SPATIAL_CONFIG.hologramForwardOffset;
      /* A hand near an edge of the frame would otherwise push the car off screen. */
      clampToView(
        this.#stage,
        this.#target,
        SPATIAL_CONFIG.viewPadding.x,
        SPATIAL_CONFIG.viewPadding.y,
      );
    } else {
      this.#sinceLost += delta;
      /* Inside the grace window the last target is held, so a dropped frame does not send the
         vehicle drifting away and back (FR-TRK-4). */
      if (this.#sinceLost * 1000 > TRACKING_CONFIG.lossGraceMs) {
        this.#tracked = false;
        this.#target.copy(this.#neutral);
      }
    }

    const grabbing = this.#updateGrab(hand);

    /* Outside the grab, so a turn still settles after the pinch is released. */
    const orientation = this.#nodes.orientation;
    if (orientation !== null) {
      orientation.rotation.x = VEHICLE_TRANSFORM.displayPitch;
      orientation.rotation.y = damp(
        orientation.rotation.y,
        this.#targetYaw,
        GRAB_CONFIG.rotationLambda,
        delta,
      );
    }

    /* Reacquisition blends over roughly the configured window rather than snapping. A held
       vehicle follows harder, so the grab reads as contact rather than as suggestion. */
    const lambda = !this.#tracked
      ? 1000 / TRACKING_CONFIG.reacquireBlendMs
      : grabbing
        ? GRAB_CONFIG.grabLambda
        : GRAB_CONFIG.followLambda;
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

  /**
   * Pinch-to-grab: hold the vehicle, and turn it with the wrist (FR-GST-10/12).
   *
   * Rotation is driven from the **wrist-roll channel**, which is measured for every hand every
   * frame and never competes for the active gesture slot — so rolling the wrist while pinching
   * cannot knock the pinch out of arbitration. The recognizer reports an absolute angle rather
   * than a delta (a pure function cannot remember the previous frame), so the difference is taken
   * here, which also means a dropped frame still yields a correct delta.
   *
   * @returns whether the vehicle is currently held.
   */
  #updateGrab(hand: HandFrame | null): boolean {
    if (hand === null) {
      this.#grabbing = false;
      this.#hasRoll = false;
      return false;
    }

    const evaluator = this.#gestures.evaluatorFor(this.#dominantIndex);
    const pinch = evaluator.confidenceOf('pinch');

    /* Hysteresis, not a single threshold: one bar would make the grab chatter as confidence
       crosses it, dropping and re-taking the car several times a second. */
    this.#grabbing = this.#grabbing ? pinch >= GRAB_CONFIG.release : pinch >= GRAB_CONFIG.engage;

    if (!this.#grabbing) {
      /* Forget the reference angle so re-grabbing does not apply the roll accumulated while the
         hand was free — otherwise letting go, turning the wrist and grabbing again would snap the
         car through everything that happened in between. */
      this.#hasRoll = false;
      return false;
    }

    const roll = evaluator.magnitudeOf('wristRoll');
    if (this.#hasRoll) {
      /* The shortest way round. `atan2` jumps by 2π at ±π, and one hand's palm axis points that way
         when it is held upright, so the seam is in the middle of its range rather than at an edge. */
      const step = Math.atan2(Math.sin(roll - this.#lastRoll), Math.cos(roll - this.#lastRoll));
      if (Math.abs(step) <= GRAB_CONFIG.maxRollDelta) {
        this.#targetYaw += step * GRAB_CONFIG.rotationGain;
      }
    }
    this.#lastRoll = roll;
    this.#hasRoll = true;
    return true;
  }

  /**
   * The hand the vehicle follows.
   *
   * Sticky: once chosen, a hand keeps the vehicle until it leaves. Re-choosing by confidence every
   * frame let two similar hands trade places, and the car jump between them.
   */
  #dominantHand(): HandFrame | null {
    const hands = this.#hands.hands;
    const current = hands[this.#dominantIndex];
    if (current?.present === true) return current;

    this.#dominantIndex = -1;
    let best: HandFrame | null = null;
    for (let i = 0; i < hands.length; i++) {
      const hand = hands[i]!;
      if (!hand.present) continue;
      if (best === null || hand.confidence > best.confidence) {
        best = hand;
        /* The evaluator index must track the hand index, or the grab would read a different
           hand's pinch than the one positioning the vehicle. */
        this.#dominantIndex = i;
      }
    }
    return best;
  }
}

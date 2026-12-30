import { Vector3 } from 'three';
import { damp } from '../animations/damp';
import { GRAB_CONFIG } from '../config/gesture.config';
import { SPATIAL_CONFIG } from '../config/spatial.config';
import { Landmark } from '../config/tracking.config';
import { VEHICLE_TRANSFORM } from '../config/vehicle.config';
import type { GestureId } from '../types/gesture';
import type { HandFrame } from '../types/tracking';
import type { FrameSystem } from '../types/system';
import type { Milliseconds, Normalized, Seconds } from '../types/units';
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

/** Whether there is a car, and whether it has finished arriving — in practice `SpawnSystem`. */
export interface Presence {
  readonly spawned: boolean;
  readonly complete: boolean;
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
 * Puts the car where the hand says, and leaves it there (FR-SPC-5, FR-GST-10/12).
 *
 * ## Summoned over the palm, then placed
 *
 * Until it has finished appearing, the car sits above the palm that called it. From then on it stays
 * where it is and only a pinch moves it. It used to trail the open hand all the time, which made the
 * pinch pointless and meant the car could never be put down.
 *
 * ## Holding is relative
 *
 * A pinch takes hold from wherever the hand is, and the car then moves by as much as the hand does, times
 * `moveGain`. Nothing jumps when the hold begins, and nobody has to aim. Either hand can do it.
 *
 * ## Dropouts are not releases
 *
 * Fingers blur and hide each other most while moving, which is when a hold matters most. A pinch that
 * looks open, or a hand that disappears, has a moment to come back before the car is let go.
 *
 * ## Damping, not snapping
 *
 * The anchor eases toward its target rather than being assigned. Even interpolated between samples, raw
 * palm motion carries enough jitter to read as buzzing. Damping is frame-rate independent.
 */
export class HologramAnchorSystem implements FrameSystem {
  readonly id = 'manipulation' as const;

  readonly #hands: HandProvider;
  readonly #nodes: VehicleNodes;
  readonly #gestures: GraspSource;
  readonly #stage: Stage;
  readonly #presence: Presence;

  /* Pre-allocated: this runs every frame and must not produce garbage (NFR-PRF-2). */
  readonly #target = new Vector3(0, SPATIAL_CONFIG.neutralHoverHeight, 0);
  readonly #palm = new Vector3();
  readonly #lastPalm = new Vector3();

  /** The palm the car is appearing over, or -1. */
  #summoner = -1;
  #floatPhase: Seconds = 0;

  /** The hand holding the car, or -1. */
  #holder = -1;
  /** How long the hold has looked broken. */
  #slipping: Milliseconds = 0;
  /** False when the next reading has nothing to be compared with. */
  #hasLast = false;
  #lastRoll = 0;
  /** Roll since taking hold, and how much of it has been passed on to the car. */
  #rolled = 0;
  #turned = 0;
  #targetYaw: number = VEHICLE_TRANSFORM.displayYaw;

  constructor(
    hands: HandProvider,
    nodes: VehicleNodes,
    gestures: GraspSource,
    stage: Stage,
    presence: Presence,
  ) {
    this.#hands = hands;
    this.#nodes = nodes;
    this.#gestures = gestures;
    this.#stage = stage;
    this.#presence = presence;
  }

  /** Index of the hand holding the car, or -1. */
  get holdingHand(): number {
    return this.#holder;
  }

  /** Whether the vehicle is currently held. */
  get grabbing(): boolean {
    return this.#holder >= 0;
  }

  update(delta: Seconds, _elapsed: Seconds): void {
    const { anchor, orientation } = this.#nodes;
    if (anchor === null) return;

    if (this.#presence.complete) {
      this.#updateHold(delta * 1000);
    } else {
      this.#holder = -1;
      this.#followSummoner();
    }

    /* The car, not just the hand, has to stay on screen. Clamping the target itself also means that
       pushing on past the edge stores nothing up: coming back moves the car at once. */
    clampToView(
      this.#stage,
      this.#target,
      SPATIAL_CONFIG.viewPadding.x,
      SPATIAL_CONFIG.viewPadding.y,
    );

    const lambda = GRAB_CONFIG.grabLambda;
    anchor.position.x = damp(anchor.position.x, this.#target.x, lambda, delta);
    anchor.position.y = damp(anchor.position.y, this.#target.y, lambda, delta);
    anchor.position.z = damp(anchor.position.z, this.#target.z, lambda, delta);
    anchor.scale.setScalar(
      damp(
        anchor.scale.x,
        this.grabbing ? GRAB_CONFIG.heldScale : 1,
        GRAB_CONFIG.heldScaleLambda,
        delta,
      ),
    );

    /* Outside the hold, so a turn still settles after the pinch is released. */
    if (orientation !== null) {
      orientation.rotation.x = VEHICLE_TRANSFORM.displayPitch;
      orientation.rotation.y = damp(
        orientation.rotation.y,
        this.#targetYaw,
        GRAB_CONFIG.rotationLambda,
        delta,
      );
    }

    this.#applyIdleFloat(delta);
  }

  /**
   * The idle bob (FR-SPN-5). Amplitude is 8 mm over a 4.2 s period: perceptible as "alive", never as
   * bobbing.
   */
  #applyIdleFloat(delta: Seconds): void {
    const float = this.#nodes.float;
    if (float === null) return;

    this.#floatPhase += delta;
    const period = SPATIAL_CONFIG.idleFloatPeriodMs / 1000;
    const phase = (this.#floatPhase / period) * Math.PI * 2;
    float.position.y = Math.sin(phase) * SPATIAL_CONFIG.idleFloatAmplitude;
  }

  #followSummoner(): void {
    if (!this.#presence.spawned) this.#targetYaw = VEHICLE_TRANSFORM.displayYaw;

    const { hands } = this.#hands;
    /* Sticky: re-choosing by confidence every frame let two similar hands trade the car back and forth. */
    if (hands[this.#summoner]?.present !== true) {
      this.#summoner = -1;
      for (let i = 0; i < hands.length; i++) {
        const best = hands[this.#summoner]?.confidence ?? 0;
        if (hands[i]!.present && hands[i]!.confidence > best) this.#summoner = i;
      }
    }
    const hand = hands[this.#summoner];
    /* The hand has gone: the car carries on appearing where it was. */
    if (hand === undefined) return;

    projectPalmToScene(this.#stage, hand, this.#target);
    /* Straight up and toward the viewer, not along the palm normal, which would swing the car about as
       the wrist turned. */
    this.#target.y += SPATIAL_CONFIG.hologramOffset;
    this.#target.z += SPATIAL_CONFIG.hologramForwardOffset;
  }

  #updateHold(elapsed: Milliseconds): void {
    const { hands } = this.#hands;

    if (this.#holder >= 0) {
      const present = hands[this.#holder]?.present === true;
      if (present && this.#pinch(this.#holder) >= GRAB_CONFIG.release) {
        this.#slipping = 0;
      } else {
        this.#slipping += elapsed;
        if (this.#slipping > (present ? GRAB_CONFIG.letGoMs : GRAB_CONFIG.lostHandMs)) {
          this.#holder = -1;
        } else {
          /* A hand that vanished may be found again anywhere, so start afresh from there. One that only
             seemed to open kept moving, and the car catches up. */
          if (!present) this.#hasLast = false;
          return;
        }
      }
    }

    if (this.#holder < 0) {
      for (let i = 0; i < hands.length; i++) {
        if (!hands[i]!.present || this.#pinch(i) < GRAB_CONFIG.engage) continue;
        this.#holder = i;
        this.#slipping = 0;
        this.#hasLast = false;
        this.#rolled = 0;
        this.#turned = 0;
        break;
      }
      if (this.#holder < 0) return;
    }

    projectPalmToScene(this.#stage, hands[this.#holder]!, this.#palm);
    const roll = this.#gestures.evaluatorFor(this.#holder).magnitudeOf('wristRoll');
    if (this.#hasLast) {
      this.#target.x += (this.#palm.x - this.#lastPalm.x) * GRAB_CONFIG.moveGain;
      this.#target.y += (this.#palm.y - this.#lastPalm.y) * GRAB_CONFIG.moveGain;
      this.#turn(roll - this.#lastRoll);
    }
    this.#lastPalm.copy(this.#palm);
    this.#lastRoll = roll;
    this.#hasLast = true;
  }

  /**
   * Wrist roll turns the car. The angle comes from its own channel, which never competes for the active
   * gesture, so rolling the wrist cannot knock out the pinch.
   */
  #turn(difference: number): void {
    /* The shortest way round. `atan2` jumps by 2π at ±π, and one hand's palm axis points that way when it
       is held upright, so the seam is in the middle of its range rather than at an edge. */
    const step = Math.atan2(Math.sin(difference), Math.cos(difference));
    if (Math.abs(step) > GRAB_CONFIG.maxRollDelta) return;
    this.#rolled += step;
    const past = Math.max(Math.abs(this.#rolled) - GRAB_CONFIG.rotationSlack, 0);
    const turned = Math.sign(this.#rolled) * past;
    this.#targetYaw += (turned - this.#turned) * GRAB_CONFIG.rotationGain;
    this.#turned = turned;
  }

  #pinch(index: number): Normalized {
    return this.#gestures.evaluatorFor(index).confidenceOf('pinch');
  }
}

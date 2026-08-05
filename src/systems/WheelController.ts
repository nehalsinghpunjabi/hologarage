import { useAppStore } from '../state/store';
import { hasParts } from '../models/VehicleRig';
import type { FrameSystem } from '../types/system';
import type { Radians, Seconds } from '../types/units';
import type { WheelId } from '../types/vehicle';
import type { EngineController } from './EngineController';
import type { VehicleRuntime } from './VehicleRuntime';

/**
 * Wheel spin and inertia (FR-WHL-1 … FR-WHL-6).
 *
 * ## Inertia, not a timed fade
 *
 * On release the wheel decelerates under friction rather than easing to zero over a fixed
 * duration. The difference is legible: a fast-spun wheel should coast noticeably longer than a
 * slow one, and only an integrated velocity does that.
 *
 * ## Calipers stay put
 *
 * Rotation is applied to the wheel group only. The adapter emitted calipers as separate sibling
 * groups precisely so that a spinning wheel does not drag its brakes around with it (FR-WHL-6).
 *
 * ## Gated on the engine
 *
 * FR-WHL-1 requires a running engine. The gate lives here rather than in the resolver so the HUD
 * can explain *why* a pinch on a wheel did nothing.
 */

/** Angular velocity below which a wheel is considered stopped, in radians per second. */
const REST_THRESHOLD = 0.05;
/** Exponential friction coefficient. Higher stops sooner. */
const FRICTION = 0.9;
/** Hand movement is scaled into angular velocity by this factor. */
const DRAG_TO_VELOCITY = 26;
const MAX_VELOCITY = 42;

interface WheelRuntime {
  readonly id: WheelId;
  angle: Radians;
  velocity: number;
  spinning: boolean;
  published: boolean;
}

const WHEEL_IDS: readonly WheelId[] = [
  'wheelFrontLeft',
  'wheelFrontRight',
  'wheelRearLeft',
  'wheelRearRight',
];

export class WheelController implements FrameSystem {
  readonly id = 'wheels' as const;

  readonly #vehicle: VehicleRuntime;
  readonly #engine: EngineController;
  readonly #wheels = new Map<WheelId, WheelRuntime>();
  #bound = false;

  constructor(vehicle: VehicleRuntime, engine: EngineController) {
    this.#vehicle = vehicle;
    this.#engine = engine;
  }

  get available(): boolean {
    return hasParts(this.#vehicle.rig, WHEEL_IDS);
  }

  /** True when wheels exist *and* the engine is running (FR-WHL-1). */
  get interactive(): boolean {
    return this.available && this.#engine.running;
  }

  velocityOf(wheel: WheelId): number {
    return this.#wheels.get(wheel)?.velocity ?? 0;
  }

  /** Adds angular velocity from a pinch-drag. Ignored while the engine is off. */
  spin(wheel: WheelId, handDelta: number): void {
    if (!this.interactive) return;
    const runtime = this.#wheels.get(wheel);
    if (runtime === undefined) return;

    runtime.velocity += handDelta * DRAG_TO_VELOCITY;
    runtime.velocity = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, runtime.velocity));
  }

  /** Spins every wheel — used when the whole vehicle is driven rather than one wheel. */
  spinAll(handDelta: number): void {
    for (const id of this.#wheels.keys()) this.spin(id, handDelta);
  }

  update(delta: Seconds): void {
    if (!this.#bound) this.#bind();
    if (this.#wheels.size === 0) return;

    const rig = this.#vehicle.rig;
    if (rig === null) return;

    for (const runtime of this.#wheels.values()) {
      if (runtime.velocity === 0 && !runtime.spinning) continue;

      /* Frame-rate-independent friction: the same coast at 60 and 144 Hz. */
      runtime.velocity *= Math.exp(-FRICTION * delta);
      if (Math.abs(runtime.velocity) < REST_THRESHOLD) runtime.velocity = 0;

      runtime.angle += runtime.velocity * delta;

      const part = rig.parts.get(runtime.id);
      /* Wheels rotate about their lateral axis. The adapter placed each group's origin at the
         wheel centroid, so this spins about the axle rather than about the car. */
      if (part !== undefined) part.node.rotation.x = runtime.angle;

      const spinning = runtime.velocity !== 0;
      if (spinning !== runtime.spinning) {
        runtime.spinning = spinning;
        this.#publish(runtime);
      }
    }
  }

  #bind(): void {
    const rig = this.#vehicle.rig;
    if (rig === null) return;
    this.#bound = true;

    for (const id of WHEEL_IDS) {
      if (!rig.parts.has(id)) continue;
      this.#wheels.set(id, { id, angle: 0, velocity: 0, spinning: false, published: false });
    }
  }

  #publish(runtime: WheelRuntime): void {
    if (runtime.spinning === runtime.published) return;
    runtime.published = runtime.spinning;
    useAppStore.getState().setWheelSpinning(runtime.id, runtime.spinning);
  }
}

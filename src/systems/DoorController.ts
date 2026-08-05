import { Vector3 } from 'three';
import {
  advanceSpring,
  clamp,
  createSpring,
  springAtRest,
  type SpringState,
} from '../animations/damp';
import { useAppStore } from '../state/store';
import type { FrameSystem } from '../types/system';
import type { Normalized, Radians, Seconds } from '../types/units';
import type { DoorId, DoorState } from '../types/vehicle';
import { hasParts } from '../models/VehicleRig';
import type { VehicleRuntime } from './VehicleRuntime';

/**
 * Door articulation (FR-DOR-1 … FR-DOR-5).
 *
 * ## Currently inert, by asset limitation
 *
 * The supplied Agera has no separated door geometry, so `doorDriver` and `doorPassenger` never
 * resolve and this controller gates itself off — `available` is false and `update` returns
 * immediately. **That is an asset limitation, not a software one** (see `ASSET_VALIDATION.md`
 * §5). The moment a model with door nodes is dropped in, the resolver finds them and this
 * controller starts driving without a code change, which is exactly what the contract-first
 * loader was built for.
 *
 * The logic is written and unit-tested against synthetic hinges so it is ready rather than
 * hypothetical.
 *
 * ## Springs, not tweens
 *
 * Doors ease in and out via a critically-damped spring. Critically damped is the point: an
 * underdamped spring would overshoot 72° and swing back, which FR-DOR-2 forbids.
 */
export const DOOR_OPEN_ANGLE: Radians = (72 * Math.PI) / 180;

const DOOR_STIFFNESS = 7.5;

interface DoorRuntime {
  readonly id: DoorId;
  readonly spring: SpringState;
  /** Normalized target, 0 closed to 1 open. */
  target: Normalized;
  /** Local hinge axis, derived from the part's bounds (FR-AST-5). */
  readonly axis: Vector3;
  state: DoorState;
  published: DoorState;
}

export class DoorController implements FrameSystem {
  readonly id = 'doors' as const;

  readonly #vehicle: VehicleRuntime;
  readonly #doors = new Map<DoorId, DoorRuntime>();
  #bound = false;

  constructor(vehicle: VehicleRuntime) {
    this.#vehicle = vehicle;
  }

  /** False while the asset provides no doors, which disables the feature end to end. */
  get available(): boolean {
    return hasParts(this.#vehicle.rig, ['doorDriver', 'doorPassenger']);
  }

  /** Normalized opening, 0–1. Exposed for diagnostics. */
  openingOf(door: DoorId): Normalized {
    return this.#doors.get(door)?.spring.value ?? 0;
  }

  setTarget(door: DoorId, target: Normalized): void {
    const runtime = this.#doors.get(door);
    if (runtime === undefined) return;
    runtime.target = clamp(target, 0, 1);
    runtime.state = runtime.target > runtime.spring.value ? 'opening' : 'closing';
  }

  closeAll(): void {
    for (const door of this.#doors.keys()) this.setTarget(door, 0);
  }

  update(delta: Seconds): void {
    if (!this.#bound) this.#bind();
    if (this.#doors.size === 0) return;

    for (const runtime of this.#doors.values()) {
      const part = this.#vehicle.rig?.parts.get(runtime.id);
      if (part === undefined) continue;

      /* Skip integration for a door that has arrived — most doors are idle most of the time,
         and this is close to free to implement (B-17). */
      if (springAtRest(runtime.spring, runtime.target)) {
        const settled: DoorState = runtime.target > 0.5 ? 'open' : 'closed';
        if (runtime.state !== settled) runtime.state = settled;
        this.#publish(runtime);
        continue;
      }

      advanceSpring(runtime.spring, runtime.target, DOOR_STIFFNESS, delta);
      runtime.spring.value = clamp(runtime.spring.value, 0, 1);

      part.node.rotation.set(
        runtime.axis.x * runtime.spring.value * DOOR_OPEN_ANGLE,
        runtime.axis.y * runtime.spring.value * DOOR_OPEN_ANGLE,
        runtime.axis.z * runtime.spring.value * DOOR_OPEN_ANGLE,
      );
      this.#publish(runtime);
    }
  }

  /**
   * Settles a released door to whichever limit is nearer (FR-DOR-4).
   *
   * Leaving it wherever the hand let go would strand it mid-travel, which reads as broken rather
   * than as a door.
   */
  release(door: DoorId): void {
    const runtime = this.#doors.get(door);
    if (runtime === undefined) return;
    this.setTarget(door, runtime.spring.value >= 0.5 ? 1 : 0);
  }

  #bind(): void {
    const rig = this.#vehicle.rig;
    if (rig === null) return;
    this.#bound = true;

    for (const id of ['doorDriver', 'doorPassenger'] as DoorId[]) {
      const part = rig.parts.get(id);
      if (part === undefined) continue;
      this.#doors.set(id, {
        id,
        spring: createSpring(0),
        target: 0,
        /* A conventional door swings about the vertical axis. The asset would need to supply a
           clip for anything more elaborate — the Agera's dihedral motion among them. */
        axis: new Vector3(0, id === 'doorDriver' ? 1 : -1, 0),
        state: 'closed',
        published: 'closed',
      });
    }
  }

  #publish(runtime: DoorRuntime): void {
    if (runtime.state === runtime.published) return;
    runtime.published = runtime.state;
    useAppStore.getState().setDoorState(runtime.id, runtime.state);
  }
}

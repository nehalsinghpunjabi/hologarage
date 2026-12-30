import type { Intent, IntentType, MutableIntent, MutableIntentOf } from '../types/intent';
import type { QuatLike, Vec3Like } from '../types/math';
import type { Normalized, Radians } from '../types/units';
import type { DoorId, PartId, WheelId } from '../types/vehicle';
import { ObjectPool } from '../utils/pool';

/**
 * The per-frame intent queue (ARCHITECTURE.md §9.3, NFR-PRF-2, B-14).
 *
 * ## Why callers emit rather than push
 *
 * Callers do not construct intents. `queue.push({ type: 'SPAWN_VEHICLE' })` allocates an object
 * literal at the call site on every frame, which no amount of pooling inside the queue can
 * recover — an earlier version warmed a 16-object pool that was never acquired from, so it
 * reported a permanently flat `allocated` count while the resolver allocated on every push. The
 * pool existed, looked correct, and guaranteed nothing.
 *
 * Emitting through typed methods is what makes recycling real: the queue hands out an object it
 * already owns, the method fills its fields, and `drain` returns it to its pool. `allocated` is
 * then a genuine measurement that stays flat in steady state, and a test asserting so cannot
 * pass vacuously.
 *
 * One pool per intent type. A single wide record would need every field of every variant, so
 * `SPAWN_VEHICLE` would carry a `door` and a `wheel` and the discriminated union would stop
 * discriminating.
 */

type FactoryTable = { [K in IntentType]: () => MutableIntentOf<K> };

const FACTORIES: FactoryTable = {
  SPAWN_VEHICLE: () => ({ type: 'SPAWN_VEHICLE' }),
  SET_DOOR_TARGET: () => ({ type: 'SET_DOOR_TARGET', door: 'doorDriver', target: 0 }),
  CLOSE_ALL_DOORS: () => ({ type: 'CLOSE_ALL_DOORS' }),
  TOGGLE_PANELS: () => ({ type: 'TOGGLE_PANELS' }),
  DISMISS_VEHICLE: () => ({ type: 'DISMISS_VEHICLE' }),
  START_ENGINE: () => ({ type: 'START_ENGINE' }),
  SELECT_PART: () => ({ type: 'SELECT_PART', part: null }),
  GRAB_BEGIN: () => ({ type: 'GRAB_BEGIN', part: 'body' }),
  GRAB_UPDATE: () => ({
    type: 'GRAB_UPDATE',
    /* Owned mutable vectors: a pooled intent referencing caller-supplied objects would either
       alias them or force an allocation to copy. */
    deltaWorld: { x: 0, y: 0, z: 0 },
    deltaRotation: { x: 0, y: 0, z: 0, w: 1 },
  }),
  GRAB_END: () => ({ type: 'GRAB_END' }),
  ROTATE_VEHICLE: () => ({ type: 'ROTATE_VEHICLE', deltaYaw: 0, deltaPitch: 0 }),
  SPIN_WHEEL: () => ({ type: 'SPIN_WHEEL', wheel: 'wheelFrontLeft', angularVelocity: 0 }),
};

const INTENT_TYPES = Object.keys(FACTORIES) as IntentType[];

export class IntentQueue {
  readonly #pools: Record<IntentType, ObjectPool<MutableIntent>>;
  readonly #items: MutableIntent[] = [];

  constructor(warmPerType = 4) {
    const pools = {} as Record<IntentType, ObjectPool<MutableIntent>>;
    for (const type of INTENT_TYPES) {
      pools[type] = new ObjectPool<MutableIntent>(FACTORIES[type]).warm(warmPerType);
    }
    this.#pools = pools;
  }

  get size(): number {
    return this.#items.length;
  }

  /** Total intents ever constructed across every pool. Flat in steady state — this is B-14. */
  get allocated(): number {
    let total = 0;
    for (const type of INTENT_TYPES) total += this.#pools[type].created;
    return total;
  }

  /**
   * Drains in order, then returns every intent to its pool.
   *
   * Consumers receive the readonly `Intent` view and must not retain it past the callback: the
   * object is recycled as soon as the drain completes.
   */
  drain(consumer: (intent: Intent) => void): void {
    for (let i = 0; i < this.#items.length; i++) {
      consumer(this.#items[i]!);
    }
    this.clear();
  }

  /** Discards without dispatching — used when a frame is abandoned. Still recycles. */
  clear(): void {
    for (let i = 0; i < this.#items.length; i++) {
      const item = this.#items[i]!;
      this.#pools[item.type].release(item);
    }
    this.#items.length = 0;
  }

  spawnVehicle(): void {
    this.#items.push(this.#acquire('SPAWN_VEHICLE'));
  }

  togglePanels(): void {
    this.#items.push(this.#acquire('TOGGLE_PANELS'));
  }

  dismissVehicle(): void {
    this.#items.push(this.#acquire('DISMISS_VEHICLE'));
  }

  closeAllDoors(): void {
    this.#items.push(this.#acquire('CLOSE_ALL_DOORS'));
  }

  startEngine(): void {
    this.#items.push(this.#acquire('START_ENGINE'));
  }

  setDoorTarget(door: DoorId, target: Normalized): void {
    const intent = this.#acquire('SET_DOOR_TARGET');
    intent.door = door;
    intent.target = target;
    this.#items.push(intent);
  }

  selectPart(part: PartId | null): void {
    const intent = this.#acquire('SELECT_PART');
    intent.part = part;
    this.#items.push(intent);
  }

  grabBegin(part: PartId): void {
    const intent = this.#acquire('GRAB_BEGIN');
    intent.part = part;
    this.#items.push(intent);
  }

  grabUpdate(deltaWorld: Vec3Like, deltaRotation: QuatLike): void {
    const intent = this.#acquire('GRAB_UPDATE');
    /* Copied component-wise into the intent's own vectors, so the caller may reuse its scratch
       immediately and the queued value cannot change underneath the consumer. */
    intent.deltaWorld.x = deltaWorld.x;
    intent.deltaWorld.y = deltaWorld.y;
    intent.deltaWorld.z = deltaWorld.z;
    intent.deltaRotation.x = deltaRotation.x;
    intent.deltaRotation.y = deltaRotation.y;
    intent.deltaRotation.z = deltaRotation.z;
    intent.deltaRotation.w = deltaRotation.w;
    this.#items.push(intent);
  }

  grabEnd(): void {
    this.#items.push(this.#acquire('GRAB_END'));
  }

  rotateVehicle(deltaYaw: Radians, deltaPitch: Radians): void {
    const intent = this.#acquire('ROTATE_VEHICLE');
    intent.deltaYaw = deltaYaw;
    intent.deltaPitch = deltaPitch;
    this.#items.push(intent);
  }

  spinWheel(wheel: WheelId, angularVelocity: number): void {
    const intent = this.#acquire('SPIN_WHEEL');
    intent.wheel = wheel;
    intent.angularVelocity = angularVelocity;
    this.#items.push(intent);
  }

  #acquire<K extends IntentType>(type: K): MutableIntentOf<K> {
    /* The pool is keyed by discriminant, so the object it returns is that variant. TypeScript
       cannot follow the indexed lookup back to a specific member, hence the assertion; the
       `FactoryTable` type is what guarantees it holds. */
    return this.#pools[type].acquire() as MutableIntentOf<K>;
  }
}

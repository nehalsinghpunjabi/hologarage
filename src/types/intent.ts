import type { QuatLike, Vec3Like } from './math';
import type { Normalized, Radians } from './units';
import type { DoorId, PartId, WheelId } from './vehicle';

/**
 * The intent vocabulary (ARCHITECTURE.md §1.2, §9.3).
 *
 * This is the seam that keeps gesture recognition ignorant of the vehicle. A pinch recognizer
 * reports "thumb and index are 0.31 palm-spans apart"; the resolver — which knows a wheel is
 * selected — turns that into `SPIN_WHEEL`. Neither layer grows when the other does, which is
 * what makes FR-GST-14/15 achievable rather than aspirational.
 *
 * It is also the extension point for voice commands and any future input modality: emit the
 * same intents and every system downstream works unchanged.
 */
export type Intent =
  | { readonly type: 'SPAWN_VEHICLE' }
  | { readonly type: 'SET_DOOR_TARGET'; readonly door: DoorId; readonly target: Normalized }
  | { readonly type: 'CLOSE_ALL_DOORS' }
  | { readonly type: 'TOGGLE_PANELS' }
  | { readonly type: 'DISMISS_VEHICLE' }
  | { readonly type: 'START_ENGINE' }
  | { readonly type: 'SELECT_PART'; readonly part: PartId | null }
  | { readonly type: 'GRAB_BEGIN'; readonly part: PartId }
  | {
      readonly type: 'GRAB_UPDATE';
      readonly deltaWorld: Vec3Like;
      readonly deltaRotation: QuatLike;
    }
  | { readonly type: 'GRAB_END' }
  | { readonly type: 'ROTATE_VEHICLE'; readonly deltaYaw: Radians; readonly deltaPitch: Radians }
  | { readonly type: 'SPIN_WHEEL'; readonly wheel: WheelId; readonly angularVelocity: number };

export type IntentType = Intent['type'];

/**
 * Writable variants of each union member, for pooling.
 *
 * Intents are recycled rather than allocated per frame (NFR-PRF-2, B-14), which means the queue
 * must be able to refill an existing object's fields. Consumers still receive the readonly
 * `Intent` type, so nothing downstream can mutate a queued command.
 *
 * The conditional type is distributive: it maps over each union member individually rather than
 * collapsing them into one wide record, so `SPAWN_VEHICLE` never gains a `door` field.
 */
/**
 * Strips `readonly` one level into object-valued fields as well as at the top.
 *
 * `GRAB_UPDATE` carries a `Vec3Like` and a `QuatLike`, whose components are themselves readonly.
 * A shallow mapping would produce an intent whose vectors could not be refilled — so the pool
 * would be forced to allocate a fresh vector per emit, defeating the point.
 */
type Writable<T> = {
  -readonly [K in keyof T]: T[K] extends object ? { -readonly [P in keyof T[K]]: T[K][P] } : T[K];
};

export type MutableIntent = Intent extends infer Member
  ? Member extends Intent
    ? Writable<Member>
    : never
  : never;

/** The writable variant carrying a specific discriminant. */
export type MutableIntentOf<K extends IntentType> = Extract<MutableIntent, { type: K }>;

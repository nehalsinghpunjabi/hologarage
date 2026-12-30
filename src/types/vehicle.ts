/**
 * Vehicle domain types.
 *
 * `VehicleRig` itself is deliberately absent: it is a structure of `Object3D` references, and
 * defining it before Milestone 8 would mean either importing Three.js into a milestone that
 * forbids renderer work, or inventing a shape for a rig whose real requirements emerge from the
 * loader. It lands in `models/` when the loader does.
 */

/** Parts the loader attempts to resolve from a GLTF (spec §9.2). */
export type PartId =
  | 'body'
  | 'doorDriver'
  | 'doorPassenger'
  | 'hood'
  | 'engineCover'
  | 'steeringWheel'
  | 'wheelFrontLeft'
  | 'wheelFrontRight'
  | 'wheelRearLeft'
  | 'wheelRearRight'
  | 'caliperFrontLeft'
  | 'caliperFrontRight'
  | 'caliperRearLeft'
  | 'caliperRearRight'
  | 'headlights'
  | 'brakeLights'
  | 'dashboard'
  | 'exhaust';

export type DoorId = Extract<PartId, 'doorDriver' | 'doorPassenger'>;

/** Everything that opens. */
export type PanelId = DoorId | Extract<PartId, 'hood' | 'engineCover'>;

export type WheelId = Extract<
  PartId,
  'wheelFrontLeft' | 'wheelFrontRight' | 'wheelRearLeft' | 'wheelRearRight'
>;

/** Vehicle asset lifecycle. `failed` is a first-class state, not an exception (FR-ERR-3). */
export type VehicleStatus =
  'absent' | 'loading' | 'validating' | 'ready' | 'spawning' | 'active' | 'failed';

/**
 * Door lifecycle. `grabbed` is distinct from `opening`/`closing` because under FR-DOR-4 the
 * angle is driven directly by the hand rather than by a spring toward a target.
 */
export type DoorState = 'closed' | 'opening' | 'open' | 'closing' | 'grabbed';

/**
 * The outcome of validating a loaded model against the §9 asset contract (FR-AST-7).
 *
 * This is cold state: it changes once per load and drives HUD text. The rig it describes is
 * hot and lives in `models/`.
 */
export interface VehicleValidationSummary {
  /** Parts resolved successfully. */
  readonly resolved: readonly PartId[];
  /** Optional parts that were absent; each disables its dependent feature and is reported. */
  readonly missing: readonly PartId[];
  /** Features unavailable as a consequence, in user-facing language. */
  readonly degraded: readonly string[];
  /** Asset audit against B-9 / B-10 / B-11, captured at import rather than at profiling time. */
  readonly audit: {
    readonly meshes: number;
    readonly triangles: number;
    readonly materials: number;
    readonly textures: number;
    readonly textureBytes: number;
  };
}

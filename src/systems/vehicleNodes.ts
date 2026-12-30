import type { Object3D } from 'three';

/**
 * The vehicle's transform chain, shared between the scene that creates it and the systems that
 * drive it (ARCHITECTURE.md §6.3).
 *
 * `HologramAnchor → FloatOffset → VehicleOrientation → NormalizationNode → GLTF root`
 *
 * Each node has **exactly one writing system**. That is the whole point of the chain: palm
 * tracking writes the anchor, the idle bob writes the float offset, user rotation writes the
 * orientation, and normalization is set once at load. Composition is the scene graph's job, so no
 * system ever has to compose its effect with another's matrix.
 *
 * The refs start null because the scene mounts asynchronously relative to the composition root.
 * Systems registered at startup simply do nothing until the nodes exist, which is the same
 * pattern the gesture stage uses while waiting for a camera.
 */
export interface VehicleNodes {
  /** Positioned from the palm frame (FR-SPC-5). */
  anchor: Object3D | null;
  /** Continuous low-amplitude vertical bob (FR-SPN-5). */
  float: Object3D | null;
  /** User-driven rotation (FR-GST-4/12). */
  orientation: Object3D | null;
  /** The spawn particles, shown only while a spawn is playing (FR-SPN-1). */
  particles: Object3D | null;
}

export function createVehicleNodes(): VehicleNodes {
  return { anchor: null, float: null, orientation: null, particles: null };
}

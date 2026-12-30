import { Matrix4 } from 'three';
import type { Box3, Group, Mesh, MeshStandardMaterial, Object3D } from 'three';
import type { PartId, VehicleValidationSummary } from '../types/vehicle';

/**
 * The loaded vehicle, as plain data (ARCHITECTURE.md §10.1).
 *
 * This is **hot state**: node references, derived axes and a shared uniforms object, mutated by
 * controllers every frame. It is never React state and never enters the store — the store holds
 * only the vehicle's status and validation summary (ADR-3).
 *
 * Controllers bind to a rig once at load. Nothing looks a part up by name at runtime; all
 * resolution happens during construction, so the frame loop only ever dereferences.
 */

/**
 * Uniforms shared by every patched vehicle material (ADR-7).
 *
 * One object referenced by all materials means one write per frame updates the whole car, and
 * emissive coherence is structural rather than something each controller has to maintain.
 */
export interface HologramUniforms {
  /** 0 → 1 materialization progress driving the spawn dissolve (FR-SPN-1). */
  readonly uMaterialize: { value: number };
  /** 0 → 1 engine intensity driving every emissive surface (FR-ENG-6). */
  readonly uEngineIntensity: { value: number };
  /** Seconds since scene start, for scanlines and shimmer. */
  readonly uTime: { value: number };
  /** Rim-light falloff exponent. */
  readonly uFresnelPower: { value: number };
  /** Scanline frequency in local units. */
  readonly uScanlineDensity: { value: number };
  /** Hologram tint, applied in linear space. */
  readonly uHoloColor: { value: { r: number; g: number; b: number } };
  /** Which part is hovered / selected, as an index; -1 for none (FR-SEL-3/4). */
  readonly uHoveredPart: { value: number };
  readonly uSelectedPart: { value: number };
  /**
   * World → model-root transform, refreshed every frame.
   *
   * The dissolve sweep is measured up the car's own axis, but each mesh's `position` attribute is
   * in its own local frame. This matrix is what brings all 660 of them into one comparable space;
   * without it, meshes whose local origin sat outside the model's bounds discarded forever and
   * never materialized.
   */
  readonly uHoloRootInverse: { value: Matrix4 };
}

/** A part resolved from the asset, with everything the controllers need pre-computed. */
export interface VehiclePart {
  readonly id: PartId;
  readonly node: Object3D;
  /** Local-space bounds, used for pivots, proxies and hinge derivation. */
  readonly bounds: Box3;
  /** Simplified raycast target (B-5). Null when the part is not selectable. */
  readonly proxy: Mesh | null;
  /** Stable index handed to shaders for hover/selection highlighting. */
  readonly index: number;
}

export interface VehicleRig {
  /** The normalization node. Everything below is in normalized metres (FR-SPC-6). */
  readonly root: Group;
  /** The untouched GLTF scene, parented under `root`. */
  readonly source: Object3D;
  readonly parts: ReadonlyMap<PartId, VehiclePart>;
  /** Raycast targets, built once (FR-SEL-2). Never `scene.children`. */
  readonly interactive: readonly Mesh[];
  /** Every patched material, so a uniform change reaches all of them. */
  readonly materials: readonly MeshStandardMaterial[];
  readonly uniforms: HologramUniforms;
  readonly validation: VehicleValidationSummary;
  /** Scale applied by normalization, for converting local measurements back to metres. */
  readonly normalizationScale: number;
  dispose(): void;
}

export function createHologramUniforms(): HologramUniforms {
  return {
    uMaterialize: { value: 0 },
    uEngineIntensity: { value: 0 },
    uTime: { value: 0 },
    uFresnelPower: { value: 2.4 },
    uScanlineDensity: { value: 220 },
    uHoloColor: { value: { r: 0.42, g: 0.72, b: 1 } },
    uHoveredPart: { value: -1 },
    uSelectedPart: { value: -1 },
    uHoloRootInverse: { value: new Matrix4() },
  };
}

/** True when every part a feature needs is present. */
export function hasParts(rig: VehicleRig | null, parts: readonly PartId[]): boolean {
  if (rig === null) return false;
  for (const part of parts) if (!rig.parts.has(part)) return false;
  return true;
}

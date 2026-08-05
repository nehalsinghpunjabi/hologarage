import type { Object3D } from 'three';
import { forEachMesh, materialsOf, texturesOf } from './materialUtils';
import { FEATURE_REQUIREMENTS, REQUIRED_PARTS } from '../config/vehicle.config';
import type { PartId, VehicleValidationSummary } from '../types/vehicle';
import type { ResolutionResult } from './PartResolver';

/**
 * Validates a loaded asset against the contract and reports what will degrade (FR-AST-7).
 *
 * ## Reporting, not throwing
 *
 * A missing optional part disables exactly one feature. Throwing would take down a vehicle that
 * is 90% usable because it lacks an exhaust, so nothing here throws: the summary is written to
 * cold state and surfaced in the HUD, and the affected controllers gate themselves off.
 *
 * ## Wording
 *
 * Degradation messages name the **asset** as the cause, because that is where the limitation
 * lives. "Door interaction unavailable — the asset has no separated door geometry" tells the
 * reader what to fix; "doors not supported" implies the software cannot do it.
 */

export interface AssetAudit {
  readonly meshes: number;
  readonly triangles: number;
  readonly materials: number;
  readonly textures: number;
  readonly textureBytes: number;
}

export function auditAsset(root: Object3D): AssetAudit {
  let meshes = 0;
  let triangles = 0;
  const materials = new Set<unknown>();
  const textures = new Set<unknown>();
  let textureBytes = 0;

  forEachMesh(root, (mesh) => {
    meshes++;

    const geometry = mesh.geometry;
    const index = geometry.getIndex();
    if (index !== null) triangles += index.count / 3;
    else triangles += geometry.getAttribute('position').count / 3;

    for (const material of materialsOf(mesh)) {
      materials.add(material);
      for (const texture of texturesOf(material)) {
        if (textures.has(texture)) continue;
        textures.add(texture);
        const width = texture.image?.width ?? 0;
        const height = texture.image?.height ?? 0;
        /* RGBA8 plus a full mip chain is 4 x 4/3 bytes per texel. Accurate enough to hold
           against B-11; exact GPU residency depends on the driver's chosen format. */
        textureBytes += Math.round(width * height * 4 * 1.334);
      }
    }
  });

  return {
    meshes,
    triangles: Math.round(triangles),
    materials: materials.size,
    textures: textures.size,
    textureBytes,
  };
}

export interface ValidationOutcome {
  readonly summary: VehicleValidationSummary;
  /** True when a required part is absent and the vehicle cannot be used at all. */
  readonly fatal: boolean;
  readonly fatalReason: string | null;
}

export function validate(resolution: ResolutionResult, audit: AssetAudit): ValidationOutcome {
  const present = new Set<PartId>(resolution.resolved.map((part) => part.id));

  const missingRequired = REQUIRED_PARTS.filter((part) => !present.has(part));
  const degraded: string[] = [];

  for (const requirement of FEATURE_REQUIREMENTS) {
    const absent = requirement.parts.filter((part) => !present.has(part));
    if (absent.length === 0) continue;
    degraded.push(`${requirement.feature} unavailable — ${requirement.reason}.`);
  }

  const summary: VehicleValidationSummary = {
    resolved: [...present],
    missing: resolution.missing,
    degraded,
    audit: {
      meshes: audit.meshes,
      triangles: audit.triangles,
      materials: audit.materials,
      textures: audit.textures,
      textureBytes: audit.textureBytes,
    },
  };

  return {
    summary,
    fatal: missingRequired.length > 0,
    fatalReason:
      missingRequired.length > 0
        ? `The model is missing required geometry: ${missingRequired.join(', ')}.`
        : null,
  };
}

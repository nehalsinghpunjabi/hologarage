import {
  Box3,
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Vector3,
  type Material,
  type MeshPhysicalMaterial,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SELECTION_CONFIG, VEHICLE_ASSET } from '../config/vehicle.config';
import type { PartId } from '../types/vehicle';
import { auditAsset, validate } from './ContractValidator';
import { markEmissive, patchVehicleMaterials, tagPartIndex } from './MaterialPatcher';
import { normalize } from './NormalizationPass';
import { forEachMesh, materialsOf, texturesOf } from './materialUtils';
import { mergeByMaterial } from './mergeByMaterial';
import { boundsOf, resolveParts } from './PartResolver';
import { createHologramUniforms, type VehiclePart, type VehicleRig } from './VehicleRig';

/**
 * Loads and adapts the vehicle asset (T-8.1 … T-8.11).
 *
 * The pipeline is: fetch → resolve parts → audit → validate → normalize → build proxies →
 * collect materials → rig. Every step is deterministic and every failure is reported rather than
 * thrown (FR-ERR-3).
 *
 * Draco and Meshopt are not wired in. The supplied asset uses neither, and both need decoder
 * binaries that would have to be vendored to satisfy the no-runtime-CDN rule (FR-ERR-5). Adding
 * them later is a loader-local change: nothing downstream knows how the geometry arrived.
 */

export interface LoadFailure {
  readonly kind: 'missing' | 'invalid';
  readonly message: string;
  readonly detail: string;
}

export type LoadOutcome = { readonly rig: VehicleRig } | { readonly failure: LoadFailure };

export async function loadVehicle(url: string = VEHICLE_ASSET.url): Promise<LoadOutcome> {
  const loader = new GLTFLoader();

  let scene: Object3D;
  try {
    const gltf = await loader.loadAsync(url);
    scene = gltf.scene;
  } catch (error) {
    return {
      failure: {
        kind: 'missing',
        message: `The ${VEHICLE_ASSET.label} model could not be loaded.`,
        detail: `${url} — ${error instanceof Error ? error.message : String(error)}`,
      },
    };
  }

  const resolution = resolveParts(scene);
  const audit = auditAsset(scene);
  const outcome = validate(resolution, audit);

  if (outcome.fatal) {
    disposeSubtree(scene);
    return {
      failure: {
        kind: 'invalid',
        message: `The ${VEHICLE_ASSET.label} model does not satisfy the asset contract.`,
        detail: outcome.fatalReason ?? 'unknown',
      },
    };
  }

  /* After the audit, so diagnostics still describe the asset as supplied. */
  mergeByMaterial(scene, new Set(resolution.resolved.map((entry) => entry.node)));

  const { root, scale } = normalize(scene);

  /* Proxies and part records are built after normalization so their bounds are already in
     metres — controllers never have to know the source asset's units. */
  const parts = new Map<PartId, VehiclePart>();
  const interactive: Mesh[] = [];
  const proxyRoot = new Group();
  proxyRoot.name = 'SelectionProxies';
  proxyRoot.visible = false;
  root.add(proxyRoot);

  resolution.resolved.forEach((entry, index) => {
    const bounds = boundsOf(entry.node, new Box3());
    const proxy = SELECTION_CONFIG.useProxyGeometry ? buildProxy(entry.id, bounds, index) : null;
    if (proxy !== null) {
      proxyRoot.add(proxy);
      interactive.push(proxy);
    }
    parts.set(entry.id, { id: entry.id, node: entry.node, bounds, proxy, index });
  });

  const materials = collectMaterials(scene);
  disableTransmission(materials);
  const uniforms = createHologramUniforms();

  /* Part indices must be tagged before patching, because the highlight writes read them. */
  for (const part of parts.values()) tagPartIndex(part.node, part.index);

  const normalized = new Box3().setFromObject(scene, true);
  patchVehicleMaterials(
    scene,
    materials,
    uniforms,
    normalized.min.y,
    Math.max(normalized.max.y - normalized.min.y, 1e-5),
  );

  /* Lights respond to engine intensity; the body does not (FR-ENG-6). */
  const lights = parts.get('headlights');
  if (lights !== undefined) markEmissive(lights.node, 2.2);
  const brakes = parts.get('brakeLights');
  if (brakes !== undefined) markEmissive(brakes.node, 1.8);

  const rig: VehicleRig = {
    root,
    source: scene,
    parts,
    interactive,
    materials,
    uniforms,
    validation: outcome.summary,
    normalizationScale: scale,
    dispose: () => {
      disposeSubtree(root);
    },
  };

  return { rig };
}

/**
 * A selection proxy: one padded box per part (B-5).
 *
 * Raycasting 175,000 triangles to answer "is a fingertip pointing at the body" would consume the
 * entire 0.7 ms raycast sub-budget many times over, and the answer is no more correct for it. The
 * proxy carries the part index in `userData` so a hit resolves without a reverse lookup.
 */
function buildProxy(id: PartId, bounds: Box3, index: number): Mesh | null {
  const size = bounds.getSize(new Vector3());
  if (size.x <= 0 || size.y <= 0 || size.z <= 0) return null;

  const padding = SELECTION_CONFIG.proxyPadding;
  const geometry = new BoxGeometry(size.x * padding, size.y * padding, size.z * padding);
  const material = new MeshBasicMaterial({ visible: false });
  const proxy = new Mesh(geometry, material);

  proxy.name = `proxy:${id}`;
  proxy.position.copy(bounds.getCenter(new Vector3()));
  proxy.userData['partId'] = id;
  proxy.userData['partIndex'] = index;
  /* Proxies are pure raycast targets. Leaving them in the render or shadow passes would cost
     draw calls (B-9) for geometry nobody ever sees. */
  proxy.visible = false;
  proxy.castShadow = false;
  proxy.receiveShadow = false;
  proxy.matrixAutoUpdate = false;
  proxy.updateMatrix();
  return proxy;
}

/** True of physical materials too, which extend the standard one. */
function isStandard(material: Material): material is MeshStandardMaterial {
  return (material as Partial<MeshStandardMaterial>).isMeshStandardMaterial === true;
}

function isPhysical(material: MeshStandardMaterial): material is MeshPhysicalMaterial {
  return (material as Partial<MeshPhysicalMaterial>).isMeshPhysicalMaterial === true;
}

function collectMaterials(root: Object3D): MeshStandardMaterial[] {
  const seen = new Set<MeshStandardMaterial>();
  forEachMesh(root, (mesh) => {
    for (const material of materialsOf(mesh)) if (isStandard(material)) seen.add(material);
  });
  return [...seen];
}

/**
 * Drops physical transmission from glass, leaving it alpha-blended.
 *
 * Any visible material with transmission makes three.js render every opaque object a second time
 * into a texture for the glass to refract. This asset has it on two panes, so the whole car was
 * drawn twice — and what shows through a car window here is the webcam, which is not in the WebGL
 * scene and could never have appeared in that texture anyway.
 */
function disableTransmission(materials: readonly MeshStandardMaterial[]): void {
  for (const material of materials) {
    if (isPhysical(material)) material.transmission = 0;
  }
}

/** Releases every GPU resource beneath a node (ARCHITECTURE.md §4.6). */
export function disposeSubtree(root: Object3D): void {
  forEachMesh(root, (mesh) => {
    mesh.geometry.dispose();
    for (const material of materialsOf(mesh)) {
      for (const texture of texturesOf(material)) texture.dispose();
      material.dispose();
    }
  });
}

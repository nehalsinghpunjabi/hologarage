import { Matrix4, Mesh, type BufferGeometry, type Material, type Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { forEachMesh, materialsOf } from './materialUtils';

/**
 * Collapses many small meshes into one per part and material (T-15.5, B-9).
 *
 * The supplied asset arrives as 660 meshes over 19 materials, most of them fragments of a few
 * triangles. Draw calls are paid per mesh, so the CPU spent the frame issuing 660 of them to draw
 * geometry a couple of dozen would cover.
 *
 * Merging stops at part boundaries: a wheel has to keep turning on its own, so its fragments merge
 * with each other and never with the body. It runs at load rather than in the offline adapter so
 * that any conforming model benefits, and so the adapter keeps its guarantee of never touching
 * vertex data.
 */
export function mergeByMaterial(
  scene: Object3D,
  partNodes: ReadonlySet<Object3D>,
): { readonly before: number; readonly after: number } {
  scene.updateMatrixWorld(true);

  const groups = new Map<string, { owner: Object3D; material: Material; meshes: Mesh[] }>();
  let before = 0;

  forEachMesh(scene, (mesh) => {
    before++;
    const materials = materialsOf(mesh);
    const material = materials[0];
    /* Left alone: multi-material meshes, and a mesh that *is* a part — controllers hold it. */
    if (material === undefined || materials.length > 1 || partNodes.has(mesh)) return;

    const owner = ownerOf(mesh, scene, partNodes);
    const key = `${owner.uuid}|${material.uuid}|${layoutOf(mesh.geometry)}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { owner, material, meshes: [mesh] });
    else group.meshes.push(mesh);
  });

  let after = before;
  for (const { owner, material, meshes } of groups.values()) {
    if (meshes.length < 2) continue;

    const toOwner = new Matrix4().copy(owner.matrixWorld).invert();
    const baked = meshes.map((mesh) => bake(mesh, toOwner));
    /* Null when layouts disagree. The key already separates those, so this only guards a model
       nobody has tried yet — and then the originals simply stay. */
    const geometry = mergeGeometries(baked) as BufferGeometry | null;
    for (const temporary of baked) temporary.dispose();
    if (geometry === null) continue;

    const merged = new Mesh(geometry, material);
    merged.name = `${owner.name || 'vehicle'}:${material.name || 'material'}`;
    owner.add(merged);
    for (const mesh of meshes) mesh.removeFromParent();
    after -= meshes.length - 1;
  }

  return { before, after };
}

function ownerOf(mesh: Object3D, scene: Object3D, parts: ReadonlySet<Object3D>): Object3D {
  let node = mesh.parent;
  while (node !== null && node !== scene) {
    if (parts.has(node)) return node;
    node = node.parent;
  }
  return scene;
}

/** Geometries merge only when they carry the same attributes in the same format. */
function layoutOf(geometry: BufferGeometry): string {
  const attributes = Object.entries(geometry.attributes)
    .map(([name, a]) => `${name}:${a.array.constructor.name}:${a.itemSize}:${a.normalized}`)
    .sort();
  return `${attributes.join(',')}|${geometry.index === null ? 'soup' : 'indexed'}`;
}

function bake(mesh: Mesh, toOwner: Matrix4): BufferGeometry {
  const matrix = new Matrix4().multiplyMatrices(toOwner, mesh.matrixWorld);
  const geometry = mesh.geometry.clone().applyMatrix4(matrix);
  /* A mirrored transform reverses triangle winding once it is baked in; three normally compensates
     per object, which a merged object cannot do. */
  if (matrix.determinant() < 0) flipWinding(geometry);
  return geometry;
}

function flipWinding(geometry: BufferGeometry): void {
  const { index } = geometry;
  if (index === null) return;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 2));
    index.setX(i + 2, a);
  }
}

import type { Material, Mesh, Object3D } from 'three';

/**
 * Safe traversal of Three.js material and texture graphs.
 *
 * Three.js types declare `Mesh.material` and every material's texture slots as non-nullable, but
 * a GLTF can and does produce meshes with slots the loader left unset. Narrowing through
 * `unknown` rather than trusting the declaration keeps the checks honest — and keeps the linter
 * from flagging them as dead, which is what happens when you guard a value the types insist
 * cannot be null.
 *
 * Centralized because auditing, patching and disposal all need exactly the same walk.
 */

/** A texture, structurally. Avoids importing `Texture` just to duck-type one. */
export interface TextureLike {
  dispose: () => void;
  readonly image?: { readonly width?: number; readonly height?: number } | undefined;
}

export function materialsOf(mesh: Mesh): Material[] {
  const value: unknown = mesh.material;
  if (Array.isArray(value)) return value.filter(isMaterial);
  return isMaterial(value) ? [value] : [];
}

function isMaterial(value: unknown): value is Material {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { isMaterial?: unknown }).isMaterial === true
  );
}

function isTexture(value: unknown): value is TextureLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { isTexture?: unknown }).isTexture === true
  );
}

/** Every texture referenced by a material's own properties. */
export function texturesOf(material: Material): TextureLike[] {
  const found: TextureLike[] = [];
  for (const value of Object.values(material as unknown as Record<string, unknown>)) {
    if (isTexture(value)) found.push(value);
  }
  return found;
}

/** Visits every mesh in a subtree. */
export function forEachMesh(root: Object3D, visit: (mesh: Mesh) => void): void {
  root.traverse((node) => {
    /* `Partial<Mesh>` because `Object3D` has no `isMesh`; casting straight to `Mesh` would make
       the guard look statically true and hide the fact that most nodes are not meshes. */
    if ((node as Partial<Mesh>).isMesh === true) visit(node as Mesh);
  });
}

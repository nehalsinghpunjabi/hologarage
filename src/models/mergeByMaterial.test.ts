import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { mergeByMaterial } from './mergeByMaterial';

function meshAt(material: MeshStandardMaterial, x: number, scaleX = 1): Mesh {
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), material);
  mesh.position.x = x;
  mesh.scale.x = scaleX;
  return mesh;
}

function meshes(root: Object3D): Mesh[] {
  const found: Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof Mesh) found.push(node as Mesh);
  });
  return found;
}

function fixture() {
  const paint = new MeshStandardMaterial({ name: 'paint' });
  const rubber = new MeshStandardMaterial({ name: 'rubber' });
  const scene = new Group();
  const wheel = new Group();
  wheel.position.set(5, 0, 0);
  wheel.rotation.z = 0.4;
  wheel.add(meshAt(rubber, 0), meshAt(rubber, 1), meshAt(paint, 0));
  scene.add(wheel, meshAt(paint, -2), meshAt(paint, -4), meshAt(rubber, -6));
  return { scene, wheel };
}

describe('mergeByMaterial', () => {
  it('leaves one mesh per part and material', () => {
    const { scene, wheel } = fixture();
    expect(mergeByMaterial(scene, new Set([wheel]))).toEqual({ before: 6, after: 4 });
    expect(meshes(scene)).toHaveLength(4);
    expect(meshes(wheel)).toHaveLength(2);
  });

  it('does not move anything', () => {
    const { scene, wheel } = fixture();
    const before = new Box3().setFromObject(scene, true);
    mergeByMaterial(scene, new Set([wheel]));
    const after = new Box3().setFromObject(scene, true);
    expect(after.min.distanceTo(before.min)).toBeLessThan(1e-5);
    expect(after.max.distanceTo(before.max)).toBeLessThan(1e-5);
  });

  it('keeps a part movable on its own', () => {
    const { scene, wheel } = fixture();
    mergeByMaterial(scene, new Set([wheel]));
    wheel.position.y = 50;
    expect(new Box3().setFromObject(scene, true).min.y).toBeLessThan(0);
    expect(new Box3().setFromObject(wheel, true).min.y).toBeGreaterThan(40);
  });

  it('flips winding for mirrored fragments, so their faces still point outward', () => {
    const material = new MeshStandardMaterial();
    const scene = new Group();
    scene.add(meshAt(material, 0), meshAt(material, 3, -1));
    mergeByMaterial(scene, new Set());

    const { index, attributes } = meshes(scene)[0]!.geometry;
    const position = attributes['position']!;
    const normal = attributes['normal']!;
    for (let i = 0; i < index!.count; i += 3) {
      const [a, b, c] = [index!.getX(i), index!.getX(i + 1), index!.getX(i + 2)];
      const u = [0, 1, 2].map((k) => position.getComponent(b, k) - position.getComponent(a, k));
      const v = [0, 1, 2].map((k) => position.getComponent(c, k) - position.getComponent(a, k));
      const face = [
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
      ];
      const facing = face.reduce((sum, value, k) => sum + value * normal.getComponent(a, k), 0);
      expect(facing).toBeGreaterThan(0);
    }
  });
});

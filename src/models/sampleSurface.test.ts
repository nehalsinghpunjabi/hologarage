import { BoxGeometry, Group, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { sampleSurface } from './sampleSurface';

describe('sampleSurface', () => {
  it('puts every point on the surface, in the root space, whatever the root is doing', () => {
    const root = new Group();
    root.position.set(50, 0, 0);
    root.rotation.y = 1;
    const box = new Mesh(new BoxGeometry(2, 2, 2));
    box.position.y = 1;
    root.add(box);

    const points = sampleSurface(root, 500);
    for (let i = 0; i < points.length; i += 3) {
      const reach = Math.max(
        Math.abs(points[i]!),
        Math.abs(points[i + 1]! - 1),
        Math.abs(points[i + 2]!),
      );
      expect(reach).toBeCloseTo(1, 4);
    }
  });

  it('spreads points by area, not by triangle count', () => {
    const root = new Group();
    const big = new Mesh(new BoxGeometry(3, 3, 3));
    const dense = new Mesh(new BoxGeometry(1, 1, 1, 20, 20, 20));
    dense.position.x = 100;
    root.add(big, dense);

    const points = sampleSurface(root, 4000);
    let onDense = 0;
    for (let i = 0; i < points.length; i += 3) if (points[i]! > 50) onDense++;
    /* A tenth of the area, with 400 times the triangles. */
    expect(onDense / 4000).toBeCloseTo(0.1, 1);
  });

  it('ignores invisible meshes', () => {
    const root = new Group();
    const proxy = new Mesh(new BoxGeometry(1, 1, 1));
    proxy.visible = false;
    root.add(proxy);
    expect(sampleSurface(root, 2)).toEqual(new Float32Array(6));
  });
});

import { Matrix4, Vector3, type Object3D } from 'three';
import { forEachMesh } from './materialUtils';

/**
 * Scatters points evenly over a model's surface, in the root's own space (T-9.3).
 *
 * Evenly by _area_: choosing random vertices would crowd them into the wheel nuts, which have as many
 * vertices as the bonnet. The order is random too, so any leading slice is itself an even scatter and a
 * lower quality tier can simply draw fewer.
 */
export function sampleSurface(root: Object3D, count: number): Float32Array {
  root.updateWorldMatrix(true, true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const matrix = new Matrix4();

  const corners: number[] = [];
  const cumulative: number[] = [];
  let total = 0;
  const [a, b, c, ab, ac] = Array.from({ length: 5 }, () => new Vector3()) as [
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
  ];

  forEachMesh(root, (mesh) => {
    /* Selection proxies are boxes nobody sees. */
    if (!mesh.visible) return;
    const position = mesh.geometry.getAttribute('position');
    const { index } = mesh.geometry;
    matrix.multiplyMatrices(toRoot, mesh.matrixWorld);
    const vertices = index?.count ?? position.count;
    const at = (i: number): number => index?.getX(i) ?? i;

    for (let i = 0; i + 2 < vertices; i += 3) {
      a.fromBufferAttribute(position, at(i)).applyMatrix4(matrix);
      b.fromBufferAttribute(position, at(i + 1)).applyMatrix4(matrix);
      c.fromBufferAttribute(position, at(i + 2)).applyMatrix4(matrix);
      total += ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
      cumulative.push(total);
      corners.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
  });

  const points = new Float32Array(count * 3);
  if (total === 0) return points;

  for (let i = 0; i < count; i++) {
    const triangle = firstAtLeast(cumulative, Math.random() * total) * 9;
    /* Uniform within the triangle: reflect the half of the square that falls outside it. */
    let u = Math.random();
    let v = Math.random();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    for (let axis = 0; axis < 3; axis++) {
      const p = corners[triangle + axis]!;
      points[i * 3 + axis] =
        p + u * (corners[triangle + 3 + axis]! - p) + v * (corners[triangle + 6 + axis]! - p);
    }
  }
  return points;
}

function firstAtLeast(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

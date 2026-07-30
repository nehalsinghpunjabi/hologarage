import { describe, expect, it } from 'vitest';
import * as v3 from './vec3';

describe('vec3', () => {
  it('writes into the supplied output rather than allocating', () => {
    const out = v3.create();
    const result = v3.add(out, { x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 });

    expect(result).toBe(out);
    expect(out).toEqual({ x: 5, y: 7, z: 9 });
  });

  it('computes a cross product correctly when the output aliases an input', () => {
    /* Aliasing matters: palm-frame derivation reuses scratch vectors, so `cross(a, a, b)` is a
       real call pattern and must not read components it has already overwritten. */
    const a = v3.create(1, 0, 0);
    const b = v3.create(0, 1, 0);

    v3.cross(a, a, b);

    expect(a).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('normalizes to unit length', () => {
    const out = v3.create();
    v3.normalize(out, { x: 3, y: 4, z: 0 });

    expect(v3.length(out)).toBeCloseTo(1, 10);
    expect(out.x).toBeCloseTo(0.6, 10);
  });

  it('returns zero rather than NaN for a zero-length input', () => {
    const out = v3.create(9, 9, 9);
    v3.normalize(out, { x: 0, y: 0, z: 0 });

    expect(out).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('measures distance between points', () => {
    expect(v3.distance({ x: 0, y: 0, z: 0 }, { x: 0, y: 3, z: 4 })).toBeCloseTo(5, 10);
  });

  it('reads packed landmark triples', () => {
    const packed = new Float32Array([0, 0, 0, 1, 2, 3, 4, 5, 6]);
    const out = v3.create();

    v3.readLandmark(out, packed, 2);

    expect(out).toEqual({ x: 4, y: 5, z: 6 });
  });

  it('interpolates linearly', () => {
    const out = v3.create();
    v3.lerp(out, { x: 0, y: 0, z: 0 }, { x: 10, y: 20, z: 30 }, 0.25);

    expect(out).toEqual({ x: 2.5, y: 5, z: 7.5 });
  });
});

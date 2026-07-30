import type { MutableVec3, Vec3Like } from '../types/math';

/**
 * Out-parameter vector maths.
 *
 * Every operation writes into a caller-supplied `out` and returns it. Nothing here allocates,
 * which is what lets `perception/` derive a palm frame — several cross products and
 * normalizations per hand per frame — without producing garbage (NFR-PRF-2, B-14).
 *
 * These functions are deliberately independent of Three.js so that palm-frame and recognizer
 * maths stay testable in a Node environment with no renderer. `Vector3` satisfies `Vec3Like`
 * structurally, so scene code can pass its own objects straight in.
 */

export function set(out: MutableVec3, x: number, y: number, z: number): MutableVec3 {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export function copy(out: MutableVec3, a: Vec3Like): MutableVec3 {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}

export function add(out: MutableVec3, a: Vec3Like, b: Vec3Like): MutableVec3 {
  out.x = a.x + b.x;
  out.y = a.y + b.y;
  out.z = a.z + b.z;
  return out;
}

export function sub(out: MutableVec3, a: Vec3Like, b: Vec3Like): MutableVec3 {
  out.x = a.x - b.x;
  out.y = a.y - b.y;
  out.z = a.z - b.z;
  return out;
}

export function scale(out: MutableVec3, a: Vec3Like, s: number): MutableVec3 {
  out.x = a.x * s;
  out.y = a.y * s;
  out.z = a.z * s;
  return out;
}

export function addScaled(out: MutableVec3, a: Vec3Like, b: Vec3Like, s: number): MutableVec3 {
  out.x = a.x + b.x * s;
  out.y = a.y + b.y * s;
  out.z = a.z + b.z * s;
  return out;
}

export function dot(a: Vec3Like, b: Vec3Like): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(out: MutableVec3, a: Vec3Like, b: Vec3Like): MutableVec3 {
  /* Read all six components before writing, so `out` may alias `a` or `b`. */
  const ax = a.x;
  const ay = a.y;
  const az = a.z;
  const bx = b.x;
  const by = b.y;
  const bz = b.z;
  out.x = ay * bz - az * by;
  out.y = az * bx - ax * bz;
  out.z = ax * by - ay * bx;
  return out;
}

export function lengthSq(a: Vec3Like): number {
  return a.x * a.x + a.y * a.y + a.z * a.z;
}

export function length(a: Vec3Like): number {
  return Math.sqrt(lengthSq(a));
}

export function distanceSq(a: Vec3Like, b: Vec3Like): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

export function distance(a: Vec3Like, b: Vec3Like): number {
  return Math.sqrt(distanceSq(a, b));
}

/** Normalizes `a` into `out`. A zero-length input yields the zero vector rather than NaN. */
export function normalize(out: MutableVec3, a: Vec3Like): MutableVec3 {
  const len = length(a);
  if (len === 0) return set(out, 0, 0, 0);
  const inv = 1 / len;
  out.x = a.x * inv;
  out.y = a.y * inv;
  out.z = a.z * inv;
  return out;
}

export function lerp(out: MutableVec3, a: Vec3Like, b: Vec3Like, t: number): MutableVec3 {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  return out;
}

/** Reads landmark `index` from a packed `Float32Array` of xyz triples. */
export function readLandmark(out: MutableVec3, packed: Float32Array, index: number): MutableVec3 {
  const base = index * 3;
  out.x = packed[base]!;
  out.y = packed[base + 1]!;
  out.z = packed[base + 2]!;
  return out;
}

export function create(x = 0, y = 0, z = 0): MutableVec3 {
  return { x, y, z };
}

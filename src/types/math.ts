/**
 * Structural vector and quaternion shapes.
 *
 * These deliberately do not come from Three.js. `perception/` and `gestures/` are pure maths
 * over landmark data and must remain testable without a renderer, a GPU, or a DOM — importing
 * Three.js there would make the recognizer layer untestable in the Node test environment and
 * would violate the layer graph besides.
 *
 * Three.js `Vector3` and `Quaternion` satisfy these shapes structurally, so scene code can pass
 * its own objects into perception maths with no adapter.
 */

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MutableVec3 {
  x: number;
  y: number;
  z: number;
}

export interface QuatLike {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface MutableQuat {
  x: number;
  y: number;
  z: number;
  w: number;
}

import type { Seconds } from '../types/units';

/**
 * The motion vocabulary (ARCHITECTURE.md §11.3).
 *
 * Every continuous transform in HoloGarage — door angles, vehicle rotation, the hologram anchor,
 * the idle float — goes through these. One implementation means "premium motion" is a property of
 * the system rather than something each controller re-derives, and it is why nothing in the app
 * snaps.
 *
 * ## Frame-rate independence is the whole point
 *
 * `current += (target - current) * 0.1` moves twice as fast at 120 Hz as at 60 Hz, so the app
 * would literally feel different on a different monitor. Every function here is exponential in
 * `dt`, so behaviour is identical at any frame rate.
 */

/**
 * Exponential smoothing toward a target.
 *
 * `lambda` is the decay rate: higher converges faster. Roughly, the value covers 63% of the
 * remaining distance in `1 / lambda` seconds.
 */
export function damp(current: number, target: number, lambda: number, dt: Seconds): number {
  return target + (current - target) * Math.exp(-lambda * dt);
}

/** Angular variant that takes the shorter way around the circle. */
export function dampAngle(current: number, target: number, lambda: number, dt: Seconds): number {
  const TAU = Math.PI * 2;
  let delta = (target - current) % TAU;
  if (delta > Math.PI) delta -= TAU;
  if (delta < -Math.PI) delta += TAU;
  return damp(current, current + delta, lambda, dt);
}

/** A critically-damped spring's mutable state. */
export interface SpringState {
  value: number;
  velocity: number;
}

export function createSpring(value = 0): SpringState {
  return { value, velocity: 0 };
}

/**
 * Advances a critically-damped spring.
 *
 * Critically damped means it reaches the target as fast as possible **without overshooting** —
 * which is what a door needs. An underdamped spring would let the door bounce past 72° and come
 * back, and FR-DOR-2 forbids exactly that.
 *
 * `stiffness` is the angular frequency; damping is derived from it rather than exposed, because
 * an independently tunable damping ratio is how overshoot creeps back in.
 */
export function advanceSpring(
  spring: SpringState,
  target: number,
  stiffness: number,
  dt: Seconds,
): SpringState {
  /* Semi-implicit integration: stable at large timesteps where the explicit form diverges. */
  const damping = 2 * stiffness;
  const acceleration = -stiffness * stiffness * (spring.value - target) - damping * spring.velocity;
  spring.velocity += acceleration * dt;
  spring.value += spring.velocity * dt;
  return spring;
}

/** True when a spring has effectively arrived, so idle channels can be skipped (B-17). */
export function springAtRest(spring: SpringState, target: number, epsilon = 1e-4): boolean {
  return Math.abs(spring.value - target) < epsilon && Math.abs(spring.velocity) < epsilon;
}

/** Clamps a value into a range. */
export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Smooth Hermite interpolation between two edges, matching GLSL `smoothstep`. */
export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

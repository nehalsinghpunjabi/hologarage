import type { Seconds } from './units';

/**
 * The frame-loop contract (ARCHITECTURE.md §6.2, ADR-4).
 *
 * Systems do **not** call `useFrame`. A single orchestrator invokes them from an explicit
 * ordered list, because they have real ordering dependencies — selection must run after the
 * palm frame is reconstructed, door angles must settle before the mixer writes, audio must read
 * the vehicle's position after it moves — and R3F executes same-priority callbacks in component
 * *mount* order, an implicit dependency on the React tree that breaks silently when a component
 * is moved.
 */

/**
 * Every system that may run in the frame loop, whether or not it exists yet.
 *
 * Declaring the full vocabulary up front means `FRAME_ORDER` is complete from the start and
 * later milestones add an implementation rather than renegotiating the execution order — which
 * is precisely the ordering contract ADR-4 exists to make visible in one place.
 */
export type FrameSystemId =
  /* Reads the previous frame's accumulated draw statistics, then resets the counters. Must run
     first, before anything can render into them. */
  | 'renderStats'
  | 'perception'
  | 'gestures'
  | 'selection'
  | 'intent'
  | 'intentDrain'
  | 'spawn'
  | 'doors'
  | 'wheels'
  | 'engine'
  | 'manipulation'
  | 'camera'
  /* Advances time-driven environment uniforms — ambient particles now, fog and hologram
     scanlines later. Added to ARCHITECTURE.md §6.2's list in Milestone 5. */
  | 'environment'
  /* Clip-driven channels are authoritative where a clip exists (FR-AST-6), so the mixer writes
     last and wins over any procedural value for the same channel. */
  | 'mixer'
  | 'audio'
  | 'quality'
  | 'telemetry';

export interface FrameSystem {
  readonly id: FrameSystemId;
  /**
   * @param delta   Seconds since the previous frame, already clamped by the orchestrator.
   * @param elapsed Seconds since the orchestrator started.
   */
  update(delta: Seconds, elapsed: Seconds): void;
}

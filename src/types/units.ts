/**
 * Unit aliases.
 *
 * These are documentation, not enforcement. Branding them (`number & { __ms: never }`) would
 * make every arithmetic expression in the hot path require a cast, and the maths in
 * `perception/` and `gestures/` is dense enough that the cast noise would obscure the
 * formulae it is meant to protect. A named alias in a signature communicates the unit at the
 * point it matters — the boundary — at zero cost.
 */

/** Milliseconds. The project's default time unit, matching `performance.now()`. */
export type Milliseconds = number;

/** Seconds. Used only for frame deltas passed to integrators, where per-second rates read better. */
export type Seconds = number;

/** Metres. One world unit equals one metre (FR-SPC-2). */
export type Metres = number;

/** Radians. Every angle in the codebase is radians; degrees appear only in config and UI. */
export type Radians = number;

/** A value constrained to [0, 1] — confidences, progress, normalized targets. */
export type Normalized = number;

/** Hertz. */
export type Hertz = number;

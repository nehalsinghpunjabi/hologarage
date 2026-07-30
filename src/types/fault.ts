import type { Milliseconds } from './units';

/**
 * The fault model from ARCHITECTURE.md §14.1.
 *
 * A subsystem *reports* a fault; it does not decide what happens to the application. Only
 * `fatal` blocks the experience, and only the capability gate can produce one. Everything else
 * degrades, which is what keeps FR-ERR-* honest: the app never blanks and never shows a generic
 * error.
 */

export type FaultSeverity = 'fatal' | 'degraded' | 'warning';

/**
 * Every fault the application can raise. A closed union rather than a string so that a typo
 * cannot invent a fault code nothing handles, and so the UI can be exhaustively checked.
 */
export type FaultCode =
  /* Platform — the only source of `fatal`. */
  | 'PLATFORM_UNSUPPORTED'
  | 'INSECURE_CONTEXT'
  /* Camera (FR-ERR-1). One code per distinct cause; a generic "camera error" is useless. */
  | 'CAMERA_DENIED'
  | 'CAMERA_ABSENT'
  | 'CAMERA_BUSY'
  | 'CAMERA_CONSTRAINTS'
  | 'CAMERA_UNKNOWN'
  /* Hand tracking (FR-ERR-2). */
  | 'TRACKING_UNAVAILABLE'
  | 'TRACKING_WORKER_FAILED'
  /* Vehicle assets (FR-ERR-3, FR-AST-7). */
  | 'VEHICLE_MISSING'
  | 'VEHICLE_INVALID'
  | 'VEHICLE_PARTS_INCOMPLETE'
  /* Rendering. */
  | 'WEBGL_CONTEXT_LOST'
  /* Audio (FR-AUD-1). */
  | 'AUDIO_BLOCKED'
  /* Performance (NFR-PRF-8). */
  | 'BUDGET_EXCEEDED'
  /* A system threw inside the frame loop and was disabled for the session. */
  | 'SYSTEM_DISABLED';

export interface Fault {
  readonly code: FaultCode;
  readonly severity: FaultSeverity;
  /** User-facing and specific. Never "something went wrong". */
  readonly message: string;
  /** Developer-facing context: the underlying error, the constraint that failed, and so on. */
  readonly detail?: string;
  /** Present only when a retry is genuinely meaningful. Drives the retry affordance in the UI. */
  readonly recovery?: () => void;
  readonly raisedAt: Milliseconds;
}

/** A fault before the registry stamps it with a timestamp. */
export type FaultInput = Omit<Fault, 'raisedAt'>;

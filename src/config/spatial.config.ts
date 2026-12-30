import type { Metres } from '../types/units';

/**
 * The spatial model (spec §6).
 *
 * These constants are what make "float 15–20 cm above the palm" a literal statement rather than
 * a figure of speech. They are meaningful only because `HandFrame.palmSpan` is measured in
 * metres from MediaPipe world landmarks (FR-SPC-1/4).
 */
export const SPATIAL_CONFIG = {
  /**
   * FR-SPC-5: the hologram floats this far **above** the palm. Spec range is 0.15–0.20 m.
   *
   * Straight up, not along the palm normal. A normal-driven offset swung the vehicle in an arc
   * around the hand whenever the wrist turned, which made holding it still require holding a
   * precise pose. Wrist roll turns the car during a grab instead; the resting place stays put.
   */
  hologramOffset: 0.175,

  /**
   * How far toward the viewer the vehicle sits from the interaction plane.
   *
   * Small and positive: enough to read as floating in front of the user rather than pasted onto
   * them, without pushing it so close that it dominates the frame.
   */
  hologramForwardOffset: 0.06,
  hologramOffsetMin: 0.15,
  hologramOffsetMax: 0.2,

  /**
   * FR-SPC-6: the vehicle's longest bounding-box axis is scaled to this, whatever the source
   * model's authored units. This is what makes the loader vehicle-agnostic (G-4).
   */
  vehicleLongestAxis: 0.35,

  /**
   * Expected adult palm span (index MCP to pinky MCP). Not used to scale anything — the
   * measured value is — but a reading far outside this range indicates bad tracking and is
   * worth surfacing as low confidence.
   */
  palmSpanExpected: 0.082,
  palmSpanMin: 0.055,
  palmSpanMax: 0.12,

  /** FR-SPN-5: idle float. Low amplitude, slow period — alive, never bobbing. */
  idleFloatAmplitude: 0.008,
  idleFloatPeriodMs: 4200,

  /** Neutral hover position used while a hand is absent (FR-TRK-4). */
  neutralHoverHeight: 0.9,
} as const;

/**
 * The interaction plane (FR-SPC-3).
 *
 * MediaPipe world landmarks are metric but **hand-centred** — their origin is the hand itself, so
 * they say how big and how oriented a hand is, never where it is on screen. Screen position comes
 * from the normalized image landmarks instead, projected onto a plane in front of the camera.
 *
 * That split is deliberate: position needs screen-anchored stability, scale needs metric truth,
 * and using each source for what it is good at gets both.
 *
 * The plane's dimensions map the camera's field of view to reachable world space. They are
 * plausible defaults for a user at desk distance and are **flagged for calibration against real
 * hardware** — the mapping is only exactly right for one camera FOV and one sitting distance.
 */
export interface InteractionPlaneConfig {
  readonly width: Metres;
  readonly height: Metres;
  readonly depth: Metres;
  readonly baseHeight: Metres;
  readonly mirrorX: boolean;
}

export const INTERACTION_PLANE: InteractionPlaneConfig = {
  /** World width the full camera frame maps onto. */
  width: 1.1,
  /** World height the full camera frame maps onto. */
  height: 0.62,
  /** Distance in front of the origin the plane sits at. */
  depth: 0.15,
  /** World height of the bottom of the frame. */
  baseHeight: 0.62,
  /**
   * Webcams present a mirrored ("selfie") view, so moving a hand right moves it right on screen.
   * Without this the hologram would run away from the hand.
   */
  mirrorX: true,
};

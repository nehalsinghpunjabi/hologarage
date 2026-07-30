import type { Metres } from '../types/units';

/**
 * The spatial model (spec §6).
 *
 * These constants are what make "float 15–20 cm above the palm" a literal statement rather than
 * a figure of speech. They are meaningful only because `HandFrame.palmSpan` is measured in
 * metres from MediaPipe world landmarks (FR-SPC-1/4).
 */
export const SPATIAL_CONFIG = {
  /** FR-SPC-5: the hologram floats this far along the palm normal. Spec range is 0.15–0.20 m. */
  hologramOffset: 0.175 as Metres,
  hologramOffsetMin: 0.15 as Metres,
  hologramOffsetMax: 0.2 as Metres,

  /**
   * FR-SPC-6: the vehicle's longest bounding-box axis is scaled to this, whatever the source
   * model's authored units. This is what makes the loader vehicle-agnostic (G-4).
   */
  vehicleLongestAxis: 0.35 as Metres,

  /**
   * Expected adult palm span (index MCP to pinky MCP). Not used to scale anything — the
   * measured value is — but a reading far outside this range indicates bad tracking and is
   * worth surfacing as low confidence.
   */
  palmSpanExpected: 0.082 as Metres,
  palmSpanMin: 0.055 as Metres,
  palmSpanMax: 0.12 as Metres,

  /** FR-SPN-5: idle float. Low amplitude, slow period — alive, never bobbing. */
  idleFloatAmplitude: 0.008 as Metres,
  idleFloatPeriodMs: 4200,

  /** Neutral hover position used while a hand is absent (FR-TRK-4). */
  neutralHoverHeight: 0.9 as Metres,
} as const;

/** Quality tiers (NFR-PRF-8). Tiers hold 60 FPS on weaker hardware; they never permit a lower one. */
export type QualityTier = 'performance' | 'balanced' | 'high';

/**
 * Per-tier render settings. Consumed by `scene/` when configuring the renderer and effect
 * chain, and by particle systems when sizing their buffers.
 */
export interface QualitySettings {
  readonly tier: QualityTier;
  readonly maxPixelRatio: number;
  /** Ceiling on drawing-buffer area, whatever the window size. */
  readonly maxPixels: number;
  readonly shadowMapSize: number;
  readonly reflectionResolution: number;
  readonly bloomMipLevels: number;
  readonly depthOfField: boolean;
  readonly ambientParticles: number;
  readonly spawnParticles: number;
}

import type { QualitySettings, QualityTier } from '../types/quality';
import { PARTICLE_BUDGET } from './performance.config';

/**
 * Quality tiers (NFR-PRF-8).
 *
 * Tiers exist to *hold* 60 FPS on weaker hardware, never to permit a lower frame rate — which
 * is why no tier changes the frame-time target, only the work done inside it.
 */
export const QUALITY_SETTINGS: Readonly<Record<QualityTier, QualitySettings>> = {
  performance: {
    tier: 'performance',
    maxPixelRatio: 1.0,
    maxPixels: 1280 * 720,
    shadowMapSize: 1024,
    reflectionResolution: 256,
    bloomMipLevels: 3,
    depthOfField: false,
    ambientParticles: PARTICLE_BUDGET.ambient.performance,
    spawnParticles: PARTICLE_BUDGET.spawn.performance,
  },
  balanced: {
    tier: 'balanced',
    maxPixelRatio: 1.5,
    maxPixels: 1920 * 1080,
    shadowMapSize: 2048,
    reflectionResolution: 512,
    bloomMipLevels: 5,
    depthOfField: true,
    ambientParticles: PARTICLE_BUDGET.ambient.balanced,
    spawnParticles: PARTICLE_BUDGET.spawn.balanced,
  },
  high: {
    tier: 'high',
    maxPixelRatio: 2.0,
    maxPixels: 2560 * 1440,
    shadowMapSize: 4096,
    reflectionResolution: 1024,
    bloomMipLevels: 6,
    depthOfField: true,
    ambientParticles: PARTICLE_BUDGET.ambient.high,
    spawnParticles: PARTICLE_BUDGET.spawn.high,
  },
};

export const DEFAULT_QUALITY_TIER: QualityTier = 'balanced';

/** Tier selected when the platform reports a software rasterizer (NFR-PLT-5). */
export const SOFTWARE_RENDERER_TIER: QualityTier = 'performance';

/**
 * Hysteresis governing automatic tier changes.
 *
 * Promotion demands far more evidence than demotion, and the sticky floor guarantees the
 * controller terminates rather than oscillating — the failure mode NFR-PRF-8 explicitly
 * forbids.
 */
export const QUALITY_HYSTERESIS = {
  /** p90 frame time above this, sustained, demotes a tier. */
  demoteAboveMs: 18.0,
  demoteSustainedMs: 3000,
  /** p90 frame time below this, sustained, promotes a tier. */
  promoteBelowMs: 12.0,
  promoteSustainedMs: 10_000,
  /** Minimum interval between any two tier changes. */
  minIntervalMs: 5000,
  /** After this many demotions, promotion is disabled for the session. */
  stickyFloorAfterDemotions: 2,
} as const;

export const TIER_ORDER: readonly QualityTier[] = ['performance', 'balanced', 'high'];

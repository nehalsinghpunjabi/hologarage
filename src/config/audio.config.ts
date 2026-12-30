import type { Milliseconds, Normalized } from '../types/units';

/**
 * Sound (FR-AUD-*). Everything is synthesized; there are no recordings.
 */
export const AUDIO_CONFIG = {
  /** Relative loudness of the two sources. */
  engineGain: 0.8 as Normalized,
  spawnGain: 0.45 as Normalized,
  muteFadeMs: 60 as Milliseconds,
} as const;

/** A flat-plane V8: four firings per crank revolution, evenly spaced. */
export const ENGINE_SOUND = {
  firingsPerRevolution: 4,
  idleRpm: 950,
  /** Starter motor, then the first firing revs it up, then it settles. Seconds from the thumbs-up. */
  start: { crankRpm: 230, catchAt: 0.55, flareRpm: 3100, flareAt: 0.95, idleAt: 2.6 },
  /** Idle never holds still. Two slow unrelated wobbles, as a fraction of engine speed. */
  lope: [
    { hz: 0.73, depth: 0.018 },
    { hz: 2.9, depth: 0.009 },
  ],
} as const;

import { DEFAULT_QUALITY_TIER, TIER_ORDER } from '../../config/quality.config';
import type { QualitySlice, SliceCreator } from '../state.types';

/**
 * Quality tier state (NFR-PRF-8).
 *
 * A user override pins the tier permanently: the user's explicit choice outranks the
 * heuristic, and silently overriding it later would be worse than a few dropped frames.
 * Demotions are counted here because the sticky floor — no promotion after two demotions — is
 * what guarantees the controller terminates instead of oscillating.
 */
export const createQualitySlice: SliceCreator<QualitySlice> = (set) => ({
  tier: DEFAULT_QUALITY_TIER,
  userOverride: false,
  demotions: 0,

  setTier: (tier, source) => {
    set((current) => {
      if (source === 'auto' && current.userOverride) return current;

      const demoted = TIER_ORDER.indexOf(tier) < TIER_ORDER.indexOf(current.tier);
      return {
        tier,
        userOverride: source === 'user' ? true : current.userOverride,
        demotions: demoted ? current.demotions + 1 : current.demotions,
      };
    });
  },
});

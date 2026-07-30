import type { GestureSlice, SliceCreator } from '../state.types';

/**
 * Discrete gestures are recorded here as events (FR-REC-7). Continuous magnitudes — pinch
 * strength, wrist roll delta — are hot and never reach the store.
 */
export const createGestureSlice: SliceCreator<GestureSlice> = (set) => ({
  lastDiscrete: null,
  lastDiscreteAt: 0,
  activeContinuous: null,

  setLastDiscrete: (lastDiscrete, lastDiscreteAt) => {
    set({ lastDiscrete, lastDiscreteAt });
  },

  setActiveContinuous: (activeContinuous) => {
    set({ activeContinuous });
  },
});

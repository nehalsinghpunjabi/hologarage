import type { SliceCreator, TrackingSlice } from '../state.types';

export const createTrackingSlice: SliceCreator<TrackingSlice> = (set) => ({
  trackingStatus: 'initializing',
  handCount: 0,
  confidence: 'none',
  trackingSource: null,

  setTrackingStatus: (trackingStatus) => {
    set({ trackingStatus });
  },

  setHandPresence: (handCount, confidence) => {
    set({ handCount, confidence });
  },

  setTrackingSource: (trackingSource) => {
    set({ trackingSource });
  },
});

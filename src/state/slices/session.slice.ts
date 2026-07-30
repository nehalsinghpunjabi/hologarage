import type { SessionSlice, SliceCreator } from '../state.types';

export const createSessionSlice: SliceCreator<SessionSlice> = (set) => ({
  phase: 'probing',
  capabilities: null,

  setPhase: (phase) => {
    set({ phase });
  },

  setCapabilities: (capabilities) => {
    set({ capabilities });
  },
});

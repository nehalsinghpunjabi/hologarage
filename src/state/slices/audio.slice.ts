import type { AudioSlice, SliceCreator } from '../state.types';

export const createAudioSlice: SliceCreator<AudioSlice> = (set) => ({
  audioUnlocked: false,
  muted: false,
  masterVolume: 0.8,

  setAudioUnlocked: (audioUnlocked) => {
    set({ audioUnlocked });
  },

  setMuted: (muted) => {
    set({ muted });
  },

  setMasterVolume: (masterVolume) => {
    set({ masterVolume: Math.min(1, Math.max(0, masterVolume)) });
  },
});

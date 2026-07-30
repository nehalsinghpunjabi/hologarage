import type { SelectionSlice, SliceCreator } from '../state.types';

/**
 * Selection persists after pointing stops (FR-SEL-6): the user points, lowers their hand, then
 * pinches. Requiring both simultaneously is ergonomically hostile at desk height.
 */
export const createSelectionSlice: SliceCreator<SelectionSlice> = (set) => ({
  hovered: null,
  selected: null,

  setHovered: (hovered) => {
    set({ hovered });
  },

  setSelected: (selected) => {
    set({ selected });
  },
});

import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { createAudioSlice } from './slices/audio.slice';
import { createDiagnosticsSlice } from './slices/diagnostics.slice';
import { createGestureSlice } from './slices/gesture.slice';
import { createInteractionSlice } from './slices/interaction.slice';
import { createQualitySlice } from './slices/quality.slice';
import { createSelectionSlice } from './slices/selection.slice';
import { createSessionSlice } from './slices/session.slice';
import { createTrackingSlice } from './slices/tracking.slice';
import { createVehicleSlice } from './slices/vehicle.slice';
import type { AppState } from './state.types';

/**
 * The application store (ARCHITECTURE.md §5).
 *
 * `subscribeWithSelector` is required for the **transient** access pattern: a system that must
 * react to a cold change without polling subscribes to a selector and receives a callback with
 * no React render. The three sanctioned access patterns are:
 *
 *   - **Reactive** — `useAppStore(selector)` from a React component, via a hook in `hooks/`.
 *   - **Transient** — `useAppStore.subscribe(selector, callback)` from a system.
 *   - **Snapshot** — `useAppStore.getState()` inside the frame loop. A plain object read with
 *     no subscription and no allocation. Systems in `useFrame` always use this; subscribing
 *     per frame would be both pointless and expensive.
 */
export const useAppStore = create<AppState>()(
  subscribeWithSelector((...args) => ({
    ...createSessionSlice(...args),
    ...createTrackingSlice(...args),
    ...createGestureSlice(...args),
    ...createSelectionSlice(...args),
    ...createVehicleSlice(...args),
    ...createInteractionSlice(...args),
    ...createQualitySlice(...args),
    ...createAudioSlice(...args),
    ...createDiagnosticsSlice(...args),
  })),
);

/** Non-reactive read for use inside the frame loop and from non-React code. */
export const getAppState = (): AppState => useAppStore.getState();

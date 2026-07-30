import type { Fault } from '../../types/fault';
import type { DiagnosticsSlice, SliceCreator } from '../state.types';

/**
 * Telemetry and the fault registry (ARCHITECTURE.md §14.1).
 *
 * Telemetry numbers are the sanctioned exception to the cold-state rule: they exist purely for
 * display and are written by the orchestrator's throttled flush at 10 Hz, never per frame
 * (FR-HUD-4).
 *
 * The fault registry lives in the store rather than in a service because *every* layer needs to
 * report faults — including `perception/` and `models/`, which sit below `systems/` and could
 * not import a service that constructs them. The store is a sink that any layer may import, so
 * putting faults here is what keeps the dependency graph acyclic.
 */
export const createDiagnosticsSlice: SliceCreator<DiagnosticsSlice> = (set) => ({
  fps: 0,
  frameP90: 0,
  inferenceHz: 0,
  sampleAge: 0,
  faults: [],

  setTelemetry: ({ fps, frameP90, inferenceHz, sampleAge }) => {
    set({ fps, frameP90, inferenceHz, sampleAge });
  },

  /**
   * Faults are keyed by code: raising the same code twice replaces the entry rather than
   * accumulating duplicates. A camera that fails three times is one problem, not three, and a
   * growing list would make the panel useless precisely when the user needs it.
   */
  raiseFault: (input) => {
    set((current) => {
      const fault: Fault = { ...input, raisedAt: performance.now() };
      const existing = current.faults.findIndex((entry) => entry.code === input.code);
      if (existing === -1) return { faults: [...current.faults, fault] };

      const faults = [...current.faults];
      faults[existing] = fault;
      return { faults };
    });
  },

  clearFault: (code) => {
    set((current) => {
      const faults = current.faults.filter((entry) => entry.code !== code);
      /* Returning the same array when nothing matched keeps reference equality, so subscribers
         are not woken by a clear that changed nothing. */
      return faults.length === current.faults.length ? current : { faults };
    });
  },

  clearAllFaults: () => {
    set((current) => (current.faults.length === 0 ? current : { faults: [] }));
  },
});

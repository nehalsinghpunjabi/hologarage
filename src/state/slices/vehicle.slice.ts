import type { SliceCreator, VehicleSlice } from '../state.types';

/**
 * Only the vehicle's *status* and validation summary are cold. The rig itself — node
 * references, derived axes, shared uniforms — is hot, lives in `models/`, and is never React
 * state (ARCHITECTURE.md §10.1).
 */
export const createVehicleSlice: SliceCreator<VehicleSlice> = (set) => ({
  vehicleStatus: 'absent',
  validation: null,

  setVehicleStatus: (vehicleStatus) => {
    set({ vehicleStatus });
  },

  setValidation: (validation) => {
    set({ validation });
  },
});

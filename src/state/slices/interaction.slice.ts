import type { InteractionSlice, SliceCreator } from '../state.types';

/**
 * Door, engine and wheel *states*. The corresponding continuous values — door angle in
 * radians, wheel angular velocity, engine emissive intensity — are hot and owned by their
 * controllers.
 *
 * Doors are independently stateful (FR-DOR-5): opening one implies nothing about the other.
 */
export const createInteractionSlice: SliceCreator<InteractionSlice> = (set) => ({
  doors: {
    doorDriver: 'closed',
    doorPassenger: 'closed',
    hood: 'closed',
    engineCover: 'closed',
  },
  engineRunning: false,
  wheelsSpinning: {
    wheelFrontLeft: false,
    wheelFrontRight: false,
    wheelRearLeft: false,
    wheelRearRight: false,
  },

  setDoorState: (door, state) => {
    set((current) => ({ doors: { ...current.doors, [door]: state } }));
  },

  setEngineRunning: (engineRunning) => {
    set({ engineRunning });
  },

  setWheelSpinning: (wheel, spinning) => {
    set((current) => ({ wheelsSpinning: { ...current.wheelsSpinning, [wheel]: spinning } }));
  },
});

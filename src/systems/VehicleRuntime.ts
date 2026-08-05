import { VEHICLE_ASSET } from '../config/vehicle.config';
import { loadVehicle } from '../models/VehicleLoader';
import type { VehicleRig } from '../models/VehicleRig';
import { clearFault, report } from '../state/faults';
import { useAppStore } from '../state/store';

/**
 * Owns the vehicle's lifecycle and publishes its status (FR-ERR-3).
 *
 * Loading is kicked off in parallel with camera and tracking initialization (ARCHITECTURE.md
 * §4.1) and deliberately does **not** gate `READY`: a missing model and a broken camera are
 * different problems, and conflating them would make one look like the other.
 *
 * Consumers subscribe with `onReady`, because the rig arrives asynchronously while the scene and
 * the gesture pipeline are already running.
 */
export class VehicleRuntime {
  #rig: VehicleRig | null = null;
  #loading = false;
  readonly #listeners: ((rig: VehicleRig) => void)[] = [];

  get rig(): VehicleRig | null {
    return this.#rig;
  }

  /** Registers a consumer; fires immediately if the rig has already loaded. */
  onReady(listener: (rig: VehicleRig) => void): () => void {
    if (this.#rig !== null) listener(this.#rig);
    this.#listeners.push(listener);
    return () => {
      const index = this.#listeners.indexOf(listener);
      if (index >= 0) this.#listeners.splice(index, 1);
    };
  }

  async load(): Promise<void> {
    if (this.#loading || this.#rig !== null) return;
    this.#loading = true;

    const store = useAppStore.getState();
    store.setVehicleStatus('loading');
    clearFault('VEHICLE_MISSING');
    clearFault('VEHICLE_INVALID');
    clearFault('VEHICLE_PARTS_INCOMPLETE');

    const started = performance.now();
    const outcome = await loadVehicle();

    if ('failure' in outcome) {
      this.#loading = false;
      useAppStore.getState().setVehicleStatus('failed');
      report(
        outcome.failure.kind === 'missing' ? 'VEHICLE_MISSING' : 'VEHICLE_INVALID',
        'degraded',
        outcome.failure.message,
        outcome.failure.detail,
        () => {
          void this.load();
        },
      );
      return;
    }

    const { rig } = outcome;
    this.#rig = rig;
    this.#loading = false;

    const elapsed = performance.now() - started;
    const state = useAppStore.getState();
    state.setValidation(rig.validation);
    state.setVehicleStatus('ready');

    /* Degradation is a warning, not a failure: the vehicle works, some features do not. The
       wording names the asset as the cause because that is where the limitation lives. */
    if (rig.validation.degraded.length > 0) {
      report(
        'VEHICLE_PARTS_INCOMPLETE',
        'warning',
        `${VEHICLE_ASSET.label} loaded with reduced functionality.`,
        rig.validation.degraded.join(' '),
      );
    }

    console.info(
      `[HoloGarage] ${VEHICLE_ASSET.label} ready in ${elapsed.toFixed(0)} ms — ` +
        `${rig.validation.audit.meshes} meshes, ${rig.validation.audit.triangles.toLocaleString()} triangles, ` +
        `${rig.parts.size} parts resolved`,
    );

    for (const listener of [...this.#listeners]) listener(rig);
  }

  dispose(): void {
    this.#rig?.dispose();
    this.#rig = null;
    this.#listeners.length = 0;
  }
}

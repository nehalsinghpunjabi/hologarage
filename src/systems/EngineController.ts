import { damp } from '../animations/damp';
import { useAppStore } from '../state/store';
import type { FrameSystem } from '../types/system';
import type { Normalized, Seconds } from '../types/units';
import type { VehicleNodes } from './vehicleNodes';
import type { VehicleRuntime } from './VehicleRuntime';

/**
 * Engine state, emissive staging and idle vibration (FR-ENG-1 … FR-ENG-6).
 *
 * ## One intensity value drives everything
 *
 * Headlights, brake lights, dashboard and exhaust all read the single `uEngineIntensity` uniform
 * (ADR-7). Coherence is therefore structural: there is no way for the lights to be at 80% while
 * the dash is at 40%, because there is only one number. Independently tweened materials drift
 * apart and need N writes per frame; this is one.
 *
 * ## Staging without separate tweens
 *
 * FR-ENG-2 wants headlights, then brake lights, then dash, then exhaust — perceptibly sequential.
 * Rather than four timelines, each emissive group carries a `delay` and reads the same rising
 * intensity through its own window. One value, four apparent stages.
 *
 * ## Vibration
 *
 * Sub-millimetre amplitude on an irregular period. Regular sinusoidal shake reads as a rendering
 * artefact; summing two incommensurate frequencies reads as an engine.
 */
const START_RAMP_LAMBDA = 2.6;

export class EngineController implements FrameSystem {
  readonly id = 'engine' as const;

  readonly #vehicle: VehicleRuntime;
  readonly #nodes: VehicleNodes;

  #running = false;
  #intensity: Normalized = 0;
  #phase: Seconds = 0;
  #published = false;

  constructor(vehicle: VehicleRuntime, nodes: VehicleNodes) {
    this.#vehicle = vehicle;
    this.#nodes = nodes;
  }

  get running(): boolean {
    return this.#running;
  }

  get intensity(): Normalized {
    return this.#intensity;
  }

  /** Idempotent: repeating the gesture on a running engine is a no-op (FR-ENG-5). */
  start(): void {
    if (this.#running) return;
    if (this.#vehicle.rig === null) return;
    this.#running = true;
  }

  stop(): void {
    this.#running = false;
  }

  update(delta: Seconds): void {
    const rig = this.#vehicle.rig;
    if (rig === null) return;

    const target = this.#running ? 1 : 0;
    this.#intensity = damp(this.#intensity, target, START_RAMP_LAMBDA, delta);
    rig.uniforms.uEngineIntensity.value = this.#intensity;

    if (this.#running !== this.#published) {
      this.#published = this.#running;
      useAppStore.getState().setEngineRunning(this.#running);
    }

    this.#applyVibration(delta);
  }

  /**
   * Idle vibration (FR-ENG-4).
   *
   * Applied to the float node rather than the vehicle root so it composes with the idle bob
   * through the scene graph instead of the two systems fighting over one transform
   * (ARCHITECTURE.md §6.3).
   */
  #applyVibration(delta: Seconds): void {
    const node = this.#nodes.orientation;
    if (node === null) return;

    this.#phase += delta;
    if (this.#intensity < 0.01) {
      node.position.x = 0;
      node.position.y = 0;
      return;
    }

    /* Two incommensurate frequencies: the sum never repeats on a period a viewer can latch on to,
       which is what separates "engine" from "flicker". */
    const amplitude = 0.00035 * this.#intensity;
    node.position.x = Math.sin(this.#phase * 47.3) * amplitude;
    node.position.y = Math.sin(this.#phase * 61.7 + 1.7) * amplitude * 0.7;
  }
}

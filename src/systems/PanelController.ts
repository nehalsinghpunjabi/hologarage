import type { Vector3 } from 'three';
import {
  advanceSpring,
  clamp,
  createSpring,
  springAtRest,
  type SpringState,
} from '../animations/damp';
import { PANEL_MOTION, VEHICLE_TRANSFORM } from '../config/vehicle.config';
import { useAppStore } from '../state/store';
import type { FrameSystem } from '../types/system';
import type { Milliseconds, Normalized, Seconds } from '../types/units';
import type { DoorState, PanelId } from '../types/vehicle';
import type { VehicleRuntime } from './VehicleRuntime';

/**
 * Opens and closes the doors, hood and engine cover (FR-DOR-1 … FR-DOR-5).
 *
 * How each one moves is data, in `PANEL_MOTION`: how far it slides out and how far it turns about its
 * hinge. The panel's node already sits on that hinge with its axes along the car's, which
 * `build/splitPanels.mjs` takes care of, so this only has to turn it. Panels a model does not have are
 * skipped.
 *
 * Springs, not tweens: reversing halfway carries on from the current speed. Critically damped, so a
 * panel never swings past its stop.
 */
interface Panel {
  readonly id: PanelId;
  readonly spring: SpringState;
  /** Where the asset put it, which is closed. */
  readonly rest: Vector3;
  target: Normalized;
  /** Time still to wait before moving, so the panels go one after another. */
  delay: Milliseconds;
  published: DoorState;
}

const PANEL_IDS = Object.keys(PANEL_MOTION) as PanelId[];

export class PanelController implements FrameSystem {
  readonly id = 'doors' as const;

  readonly #vehicle: VehicleRuntime;
  readonly #panels = new Map<PanelId, Panel>();
  /** Model units per normalized metre. */
  #units = 1;
  #bound = false;

  constructor(vehicle: VehicleRuntime) {
    this.#vehicle = vehicle;
  }

  /** False when the asset provides no panel at all, which disables the feature. */
  get available(): boolean {
    this.#bind();
    return this.#panels.size > 0;
  }

  /** Whether the car is open, or on its way there. */
  get open(): boolean {
    for (const panel of this.#panels.values()) if (panel.target > 0) return true;
    return false;
  }

  /** Normalized opening, 0–1. Exposed for diagnostics. */
  openingOf(id: PanelId): Normalized {
    return this.#panels.get(id)?.spring.value ?? 0;
  }

  setTarget(id: PanelId, target: Normalized, delay: Milliseconds = 0): void {
    this.#bind();
    const panel = this.#panels.get(id);
    if (panel === undefined) return;
    panel.target = clamp(target, 0, 1);
    panel.delay = delay;
  }

  /** Opens everything, or closes everything if any of it is open. */
  toggleAll(): void {
    this.#bind();
    const target = this.open ? 0 : 1;
    for (const id of this.#panels.keys()) this.setTarget(id, target, PANEL_MOTION[id].delayMs);
  }

  closeAll(): void {
    for (const id of this.#panels.keys()) this.setTarget(id, 0);
  }

  update(delta: Seconds): void {
    this.#bind();
    for (const panel of this.#panels.values()) {
      if (panel.delay > 0) {
        panel.delay -= delta * 1000;
        continue;
      }
      /* Arrived, which is most panels most of the time (B-17). */
      if (!springAtRest(panel.spring, panel.target)) {
        advanceSpring(panel.spring, panel.target, PANEL_MOTION[panel.id].stiffness, delta);
        panel.spring.value = clamp(panel.spring.value, 0, 1);
        this.#pose(panel);
      }
      this.#publish(panel);
    }
  }

  #pose({ id, spring, rest }: Panel): void {
    const node = this.#vehicle.rig?.parts.get(id)?.node;
    if (node === undefined) return;
    const { slide, slideBy, turn } = PANEL_MOTION[id];
    /* The slide finishes first, so a door is clear of the body before it swings. */
    const out = Math.min(spring.value / slideBy, 1) * this.#units;
    node.position.set(rest.x + slide.x * out, rest.y + slide.y * out, rest.z + slide.z * out);
    node.rotation.x = turn * spring.value;
  }

  #bind(): void {
    const { rig } = this.#vehicle;
    if (this.#bound || rig === null) return;
    this.#bound = true;
    this.#units = VEHICLE_TRANSFORM.longestAxis / rig.normalizationScale;

    for (const id of PANEL_IDS) {
      const part = rig.parts.get(id);
      if (part === undefined) continue;
      this.#panels.set(id, {
        id,
        spring: createSpring(0),
        rest: part.node.position.clone(),
        target: 0,
        delay: 0,
        published: 'closed',
      });
    }
  }

  #publish(panel: Panel): void {
    const { id, spring, target } = panel;
    const settled = Math.abs(spring.value - target) < 0.01;
    const state: DoorState =
      target > 0 ? (settled ? 'open' : 'opening') : settled ? 'closed' : 'closing';
    if (state === panel.published) return;
    panel.published = state;
    useAppStore.getState().setDoorState(id, state);
  }
}

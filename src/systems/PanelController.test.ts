import { Group } from 'three';
import { describe, expect, it } from 'vitest';
import { PANEL_MOTION } from '../config/vehicle.config';
import type { PanelId } from '../types/vehicle';
import { PanelController } from './PanelController';
import type { VehicleRuntime } from './VehicleRuntime';

function harness(ids = Object.keys(PANEL_MOTION) as PanelId[]) {
  const nodes = new Map(ids.map((id) => [id, new Group()]));
  for (const node of nodes.values()) node.position.set(1, 2, 3);
  const vehicle = {
    rig: { normalizationScale: 1, parts: new Map([...nodes].map(([id, node]) => [id, { node }])) },
  } as unknown as VehicleRuntime;
  const panels = new PanelController(vehicle);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) panels.update(1 / 60);
  };
  return { panels, nodes, run };
}

describe('PanelController', () => {
  it('opens every panel to its stop, never past it, and closes them where they started', () => {
    const { panels, nodes, run } = harness();
    panels.toggleAll();
    for (let i = 0; i < 300; i++) {
      run(1 / 60);
      for (const [id, node] of nodes) {
        const { turn } = PANEL_MOTION[id];
        expect(node.rotation.x / turn).toBeLessThanOrEqual(1);
      }
    }
    for (const [id, node] of nodes) expect(node.rotation.x).toBeCloseTo(PANEL_MOTION[id].turn, 2);
    /* Doors stand clear of the body on their own sides. */
    expect(nodes.get('doorDriver')!.position.x).toBeGreaterThan(1);
    expect(nodes.get('doorPassenger')!.position.x).toBeLessThan(1);

    panels.toggleAll();
    run(5);
    for (const node of nodes.values()) {
      expect(node.rotation.x).toBeCloseTo(0, 2);
      expect(node.position.x).toBeCloseTo(1, 2);
    }
  });

  it('turns round halfway', () => {
    const { panels, run } = harness();
    panels.toggleAll();
    run(0.5);
    const partway = panels.openingOf('doorDriver');
    expect(partway).toBeGreaterThan(0.1);
    panels.toggleAll();
    run(3);
    expect(panels.openingOf('doorDriver')).toBeLessThan(0.01);
  });

  it('works with whatever panels the model has', () => {
    expect(harness([]).panels.available).toBe(false);
    const { panels, run } = harness(['hood']);
    panels.toggleAll();
    run(3);
    expect(panels.openingOf('hood')).toBeGreaterThan(0.95);
    expect(panels.openingOf('doorDriver')).toBe(0);
  });
});

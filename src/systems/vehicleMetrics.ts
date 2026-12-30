import { useAppStore } from '../state/store';
import {
  MetricOrder,
  formatBytes,
  formatCount,
  type Metric,
  type MetricProvider,
} from '../utils/metrics';
import type { PanelController } from './PanelController';
import type { EngineController } from './EngineController';
import type { SelectionSystem } from './SelectionSystem';
import type { SpawnSystem } from './SpawnSystem';
import type { VehicleRuntime } from './VehicleRuntime';
import type { WheelController } from './WheelController';

/**
 * Vehicle and interaction metrics for the developer overlay.
 *
 * Registered through the same registry as everything else (ADR-14), so `DevOverlay.tsx` gains the
 * whole vehicle subsystem without a single edit — and without `ui/` acquiring an import path into
 * `models/`, which the layer graph forbids.
 *
 * Unavailable features report *why*, naming the asset. A reader seeing "panels — unavailable"
 * learns nothing; "unavailable: asset has no door geometry" tells them where to look.
 */
export function createVehicleMetricProvider(
  vehicle: VehicleRuntime,
  spawn: SpawnSystem,
  panels: PanelController,
  engine: EngineController,
  wheels: WheelController,
  selection: SelectionSystem,
): MetricProvider {
  return {
    id: 'vehicle',
    label: 'Vehicle',
    order: MetricOrder.Interaction,
    collect(): Metric[] {
      const state = useAppStore.getState();
      const rig = vehicle.rig;

      const metrics: Metric[] = [
        {
          id: 'status',
          label: 'Status',
          value: state.vehicleStatus,
          status: state.vehicleStatus === 'failed' ? 'failure' : rig === null ? 'neutral' : 'ok',
        },
      ];

      if (rig === null) return metrics;

      const audit = rig.validation.audit;
      metrics.push(
        {
          id: 'parts',
          label: 'Parts resolved',
          value: String(rig.parts.size),
          status: 'ok',
          detail: [...rig.parts.keys()].slice(0, 6).join(', '),
        },
        {
          id: 'triangles',
          label: 'Asset triangles',
          value: formatCount(audit.triangles),
          status: 'neutral',
          detail: `${formatCount(audit.meshes)} meshes · ${audit.materials} materials`,
        },
        {
          id: 'textures',
          label: 'Texture memory',
          value: formatBytes(audit.textureBytes),
          status: 'neutral',
          detail: `${audit.textures} textures (estimated with mips)`,
        },
        {
          id: 'spawn',
          label: 'Materialize',
          value: rig.uniforms.uMaterialize.value.toFixed(2),
          status: spawn.complete ? 'ok' : 'neutral',
          detail: spawn.complete
            ? 'complete'
            : spawn.spawned
              ? 'in progress'
              : 'awaiting open palm',
        },
        {
          id: 'selection',
          label: 'Selected',
          value: selection.selected ?? '—',
          status: selection.selected === null ? 'neutral' : 'ok',
          detail: `hovering ${selection.hovered ?? 'nothing'}`,
        },
        {
          id: 'engine',
          label: 'Engine',
          value: engine.running ? 'running' : 'off',
          status: engine.running ? 'ok' : 'neutral',
          detail: `intensity ${engine.intensity.toFixed(2)}`,
        },
        {
          id: 'panels',
          label: 'Doors, hood, engine cover',
          value: panels.available ? 'available' : 'unavailable',
          status: panels.available ? 'ok' : 'neutral',
          detail: panels.available
            ? `driver ${panels.openingOf('doorDriver').toFixed(2)} · passenger ${panels.openingOf('doorPassenger').toFixed(2)} · hood ${panels.openingOf('hood').toFixed(2)} · engine ${panels.openingOf('engineCover').toFixed(2)}`
            : 'the asset has not been through build/splitPanels.mjs',
        },
        {
          id: 'wheels',
          label: 'Wheels',
          value: wheels.available
            ? wheels.interactive
              ? 'interactive'
              : 'engine off'
            : 'unavailable',
          status: wheels.available ? 'ok' : 'neutral',
          detail: wheels.available
            ? `FL ${wheels.velocityOf('wheelFrontLeft').toFixed(1)} rad/s`
            : 'asset does not provide four separable wheels',
        },
      );

      if (rig.validation.degraded.length > 0) {
        metrics.push({
          id: 'degraded',
          label: 'Asset limits',
          value: String(rig.validation.degraded.length),
          status: 'warning',
          detail: rig.validation.degraded.join(' '),
        });
      }

      return metrics;
    },
  };
}

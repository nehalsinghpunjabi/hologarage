import { Panel } from '../components/Panel';
import { Readout } from '../components/Readout';
import { StatusDot, type StatusTone } from '../components/StatusDot';
import type { LifecyclePhase } from '../types/session';
import { useAppStore } from '../state/store';

/**
 * Live subsystem status.
 *
 * This is the real diagnostics surface, not a stand-in for the HUD: it reports the session
 * lifecycle, tracking, vehicle and quality state that later milestones populate, and Milestone
 * 14 expands rather than replaces it. Until then it is how the boot sequence is observed.
 */

const PHASE_LABEL: Record<LifecyclePhase, string> = {
  probing: 'Checking capabilities',
  unsupported: 'Unsupported browser',
  environment: 'Environment live',
  initializing: 'Initializing subsystems',
  ready: 'Ready',
  shutdown: 'Shutting down',
};

const PHASE_TONE: Record<LifecyclePhase, StatusTone> = {
  probing: 'pending',
  unsupported: 'critical',
  environment: 'ok',
  initializing: 'pending',
  ready: 'ok',
  shutdown: 'idle',
};

export function BootStatus() {
  const phase = useAppStore((state) => state.phase);
  const trackingStatus = useAppStore((state) => state.trackingStatus);
  const trackingSource = useAppStore((state) => state.trackingSource);
  const vehicleStatus = useAppStore((state) => state.vehicleStatus);
  const tier = useAppStore((state) => state.tier);
  const capabilities = useAppStore((state) => state.capabilities);

  const optional = capabilities?.results.filter((entry) => !entry.required) ?? [];

  return (
    <Panel title="HoloGarage">
      <StatusDot tone={PHASE_TONE[phase]} label={PHASE_LABEL[phase]} />

      <div className="readouts">
        <Readout label="Tracking" value={trackingStatus} />
        <Readout label="Source" value={trackingSource ?? 'not selected'} />
        <Readout label="Vehicle" value={vehicleStatus} />
        <Readout label="Quality" value={tier} />
      </div>

      {optional.length > 0 && (
        <div className="optional-caps">
          <h3 className="optional-caps__title">Optional capabilities</h3>
          <ul className="optional-caps__list">
            {optional.map((entry) => (
              <li key={entry.id}>
                <StatusDot tone={entry.supported ? 'ok' : 'idle'} label={entry.label} />
              </li>
            ))}
          </ul>
          <p className="optional-caps__note">
            Absent optional features select a different implementation rather than failing — a
            missing MediaStreamTrackProcessor runs hand tracking on the main thread instead of a
            worker.
          </p>
        </div>
      )}
    </Panel>
  );
}

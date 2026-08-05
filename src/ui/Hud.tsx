import { Panel } from '../components/Panel';
import { Readout } from '../components/Readout';
import { StatusDot, type StatusTone } from '../components/StatusDot';
import type { ConfidenceBand, TrackingStatus } from '../types/tracking';
import { useAppStore } from '../state/store';

/**
 * The top-left status panel (FR-HUD-1, FR-HUD-5, FR-HUD-6).
 *
 * Reads cold state only. Every value here is written by a system at 10 Hz or slower — the hot
 * numbers behind them never enter React (ADR-3), which is what keeps the HUD from re-rendering
 * sixty times a second for a frame counter.
 *
 * The panel stays in the top-left corner and never grows into the middle of the frame, because
 * the vehicle materializes centre-screen (FR-HUD-5).
 */

const TRACKING_TONE: Record<TrackingStatus, StatusTone> = {
  initializing: 'pending',
  ready: 'pending',
  tracking: 'ok',
  lost: 'warning',
  unavailable: 'critical',
};

const TRACKING_LABEL: Record<TrackingStatus, string> = {
  initializing: 'Starting camera',
  ready: 'Waiting for a hand',
  tracking: 'Tracking',
  lost: 'Hand lost',
  unavailable: 'Tracking unavailable',
};

const CONFIDENCE_LABEL: Record<ConfidenceBand, string> = {
  none: '—',
  low: 'low',
  good: 'good',
  strong: 'strong',
};

export function Hud() {
  const fps = useAppStore((state) => state.fps);
  const frameP90 = useAppStore((state) => state.frameP90);
  const trackingStatus = useAppStore((state) => state.trackingStatus);
  const confidence = useAppStore((state) => state.confidence);
  const handCount = useAppStore((state) => state.handCount);
  const lastDiscrete = useAppStore((state) => state.lastDiscrete);
  const activeContinuous = useAppStore((state) => state.activeContinuous);
  const selected = useAppStore((state) => state.selected);
  const vehicleStatus = useAppStore((state) => state.vehicleStatus);
  const engineRunning = useAppStore((state) => state.engineRunning);

  const gesture = activeContinuous ?? lastDiscrete;

  return (
    <Panel title="HoloGarage">
      <StatusDot tone={TRACKING_TONE[trackingStatus]} label={TRACKING_LABEL[trackingStatus]} />

      <div className="readouts">
        <Readout label="FPS" value={fps > 0 ? fps.toFixed(0) : '—'} />
        <Readout label="Frame" value={frameP90 > 0 ? `${frameP90.toFixed(1)} ms` : '—'} />
        <Readout label="Gesture" value={gesture ?? '—'} mono={false} />
        <Readout label="Selected" value={selected ?? '—'} mono={false} />
        <Readout
          label="Hands"
          value={handCount > 0 ? `${handCount} · ${CONFIDENCE_LABEL[confidence]}` : '—'}
        />
        <Readout label="Vehicle" value={vehicleStatus} mono={false} />
      </div>

      {engineRunning && <StatusDot tone="ok" label="Engine running" />}
    </Panel>
  );
}

import type { ReactNode } from 'react';
import { Panel } from '../components/Panel';
import { StatusDot } from '../components/StatusDot';
import { useAppStore } from '../state/store';

/**
 * The platform gate (T-4.11, NFR-PLT-4).
 *
 * This is the application's only fatal path. It names the specific missing capability rather
 * than reporting a generic failure, because "your browser lacks WebGL 2" is actionable and
 * "something went wrong" is not.
 *
 * It runs before anything else for a practical reason as well: every later stage assumes its
 * results, so failing here avoids a cascade of downstream errors that would each need their own
 * explanation.
 */
export function CapabilityGate({ children }: { readonly children: ReactNode }) {
  const phase = useAppStore((state) => state.phase);
  const capabilities = useAppStore((state) => state.capabilities);

  if (phase === 'probing' || capabilities === null) {
    return (
      <div className="gate">
        <Panel title="HoloGarage">
          <StatusDot tone="pending" label="Checking browser capabilities" />
        </Panel>
      </div>
    );
  }

  if (capabilities.supported) return <>{children}</>;

  return (
    <div className="gate">
      <Panel title="This browser cannot run HoloGarage" tone="critical">
        <p className="gate__lede">
          HoloGarage needs real-time graphics and camera features that are not available here. It is
          built for Chrome or Edge, version 120 or newer, on a device with hardware graphics
          acceleration.
        </p>
        <ul className="gate__list">
          {capabilities.results.map((entry) => (
            <li key={entry.id}>
              <StatusDot
                tone={entry.supported ? 'ok' : entry.required ? 'critical' : 'idle'}
                label={entry.label}
              />
              {!entry.supported && entry.detail !== undefined && (
                <span className="gate__detail">{entry.detail}</span>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

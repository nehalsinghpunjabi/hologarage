import { Panel } from '../components/Panel';
import { StatusDot } from '../components/StatusDot';
import type { FaultSeverity } from '../types/fault';
import { useAppStore } from '../state/store';

const TONE_BY_SEVERITY = {
  fatal: 'critical',
  degraded: 'warning',
  warning: 'pending',
} as const satisfies Record<FaultSeverity, string>;

const PANEL_TONE_BY_SEVERITY = {
  fatal: 'critical',
  degraded: 'warning',
  warning: 'neutral',
} as const satisfies Record<FaultSeverity, string>;

/**
 * Renders the fault registry (T-4.14, FR-ERR-1/2/3).
 *
 * Faults carry a user-facing `message` and a developer-facing `detail`; both are shown, because
 * the person debugging and the person using the app are frequently the same person and neither
 * is served by hiding the other's information.
 *
 * A `recovery` callback renders as a retry affordance, which is what makes camera denial a
 * recoverable state rather than a dead end (FR-BOOT-3).
 */
export function FaultList() {
  const faults = useAppStore((state) => state.faults);

  if (faults.length === 0) return null;

  /* Most severe first: a fatal fault is the reason for any degraded ones beneath it. */
  const ordered = [...faults].sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
  const worst = ordered[0]?.severity ?? 'warning';

  return (
    <Panel title="Diagnostics" tone={PANEL_TONE_BY_SEVERITY[worst]}>
      <ul className="faults">
        {ordered.map((fault) => (
          <li key={fault.code} className="faults__item">
            <StatusDot tone={TONE_BY_SEVERITY[fault.severity]} label={fault.message} />
            {fault.detail !== undefined && <p className="faults__detail">{fault.detail}</p>}
            {fault.recovery !== undefined && (
              <button type="button" className="faults__retry" onClick={fault.recovery}>
                Retry
              </button>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function severityRank(severity: FaultSeverity): number {
  switch (severity) {
    case 'fatal':
      return 0;
    case 'degraded':
      return 1;
    case 'warning':
      return 2;
  }
}

import { useCallback, useState } from 'react';
import { useMetrics } from '../hooks/useMetrics';
import type { MetricStatus } from '../utils/metrics';

/**
 * The developer overlay.
 *
 * ## Zero cost in production
 *
 * This module is only ever reached through a `__DEV__` guard at its single call site in
 * `App.tsx`. `__DEV__` is a Vite `define`, so in a production build the branch folds to `false`,
 * the JSX is removed, and the import becomes unreferenced — the bundler then drops this module
 * and everything it pulls in. The bundle measurement in `CHANGELOG.md` confirms the entry chunk
 * is unchanged with the overlay present.
 *
 * ## Extensibility
 *
 * This component renders whatever is in the metric registry and knows nothing about what
 * produces it. Milestone 6 adds MediaPipe inference latency, worker latency and sample age;
 * Milestone 7 adds gesture confidence; Milestone 10 adds the selected object. Each registers a
 * provider. **None of them edits this file** — which is also why the overlay does not need an
 * import path into `perception/` or `gestures/`, layers `ui/` is forbidden from touching.
 */
const STATUS_SYMBOL: Record<MetricStatus, string> = {
  ok: '●',
  warning: '▲',
  failure: '■',
  neutral: '·',
};

export function DevOverlay() {
  const groups = useMetrics();
  /* Closed until asked for: open, it covers a third of the camera feed. */
  const [collapsed, setCollapsed] = useState(true);

  const toggle = useCallback(() => {
    setCollapsed((value) => !value);
  }, []);

  const failures = groups.reduce(
    (count, group) => count + group.metrics.filter((m) => m.status === 'failure').length,
    0,
  );
  const warnings = groups.reduce(
    (count, group) => count + group.metrics.filter((m) => m.status === 'warning').length,
    0,
  );

  return (
    <aside className={`devoverlay${collapsed ? ' devoverlay--collapsed' : ''}`}>
      <button type="button" className="devoverlay__header" onClick={toggle}>
        <span className="devoverlay__title">Diagnostics</span>
        <span className="devoverlay__summary">
          {failures > 0 && (
            <span className="devoverlay__badge devoverlay__badge--failure">{failures}</span>
          )}
          {warnings > 0 && (
            <span className="devoverlay__badge devoverlay__badge--warning">{warnings}</span>
          )}
          <span className="devoverlay__chevron">{collapsed ? '+' : '−'}</span>
        </span>
      </button>

      {!collapsed && (
        <div className="devoverlay__body">
          {groups.length === 0 && (
            <p className="devoverlay__empty">No metric providers registered.</p>
          )}

          {groups.map((group) => (
            <section key={group.id} className="devgroup">
              <h3 className="devgroup__title">{group.label}</h3>
              <dl className="devgroup__list">
                {group.metrics.map((metric) => (
                  <div key={metric.id} className={`devmetric devmetric--${metric.status}`}>
                    <dt className="devmetric__label">
                      <span className="devmetric__status" aria-hidden="true">
                        {STATUS_SYMBOL[metric.status]}
                      </span>
                      {metric.label}
                    </dt>
                    <dd className="devmetric__value">{metric.value}</dd>
                    {metric.detail !== undefined && (
                      <dd className="devmetric__detail">{metric.detail}</dd>
                    )}
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      )}
    </aside>
  );
}

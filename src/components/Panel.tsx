import type { ReactNode } from 'react';

/**
 * A titled surface. Presentational only — no store access, no domain knowledge — so it can be
 * reused by the HUD, the diagnostics panel and the capability gate without any of them
 * inheriting the others' concerns.
 */
export function Panel({
  title,
  children,
  tone = 'neutral',
}: {
  readonly title?: string;
  readonly children: ReactNode;
  readonly tone?: 'neutral' | 'warning' | 'critical';
}) {
  return (
    <section className={`panel panel--${tone}`}>
      {title !== undefined && <h2 className="panel__title">{title}</h2>}
      <div className="panel__body">{children}</div>
    </section>
  );
}

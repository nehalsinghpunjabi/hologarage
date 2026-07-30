export type StatusTone = 'ok' | 'pending' | 'warning' | 'critical' | 'idle';

/**
 * A status indicator that pairs colour with a text label.
 *
 * Colour alone is never the only signal — the label is always rendered, so the indicator
 * remains readable to a colour-blind user and in a screenshot.
 */
export function StatusDot({ tone, label }: { readonly tone: StatusTone; readonly label: string }) {
  return (
    <span className="status">
      <span className={`status__dot status__dot--${tone}`} aria-hidden="true" />
      <span className="status__label">{label}</span>
    </span>
  );
}

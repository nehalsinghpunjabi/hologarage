/**
 * A labelled value.
 *
 * Numerics render in a monospace face so digits do not shift horizontally as they change —
 * a readout whose label jitters as the FPS counter updates reads as noise rather than data
 * (FR-HUD-6).
 */
export function Readout({
  label,
  value,
  mono = true,
}: {
  readonly label: string;
  readonly value: string;
  readonly mono?: boolean;
}) {
  return (
    <div className="readout">
      <span className="readout__label">{label}</span>
      <span className={mono ? 'readout__value readout__value--mono' : 'readout__value'}>
        {value}
      </span>
    </div>
  );
}

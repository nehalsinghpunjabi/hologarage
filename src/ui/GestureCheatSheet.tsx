import { useAppStore } from '../state/store';

/**
 * The always-visible gesture reference (FR-HUD-2, R-6).
 *
 * A first-time user gets no tutorial, so this is the entire discovery mechanism for the
 * interface (FR-CTX-1). It stays compact and pinned to the bottom edge, out of the vehicle's
 * central region (FR-HUD-5).
 *
 * The currently-active gesture is highlighted, which turns the sheet into live feedback: a user
 * whose peace sign is not registering can see that the app is reading a fist instead.
 *
 * Gestures whose feature the asset cannot support are shown **dimmed with a reason**, rather than
 * hidden. Hiding them would make the vocabulary look inconsistent between models; explaining them
 * tells the user the limitation is the car, not the app.
 */

interface Entry {
  readonly id: string;
  readonly glyph: string;
  readonly label: string;
  readonly action: string;
}

const ENTRIES: readonly Entry[] = [
  { id: 'openPalm', glyph: '🖐', label: 'Open palm', action: 'Summon vehicle' },
  { id: 'point', glyph: '☝', label: 'Point', action: 'Hover & select' },
  { id: 'pinch', glyph: '🤏', label: 'Pinch', action: 'Grab selection' },
  { id: 'thumbsUp', glyph: '👍', label: 'Thumbs up', action: 'Start engine' },
  { id: 'peace', glyph: '✌', label: 'Peace', action: 'Passenger door' },
  { id: 'threeFingers', glyph: '🤟', label: 'Three fingers', action: 'Driver door' },
  { id: 'fist', glyph: '✊', label: 'Fist', action: 'Close doors' },
];

export function GestureCheatSheet() {
  const active = useAppStore((state) => state.activeContinuous);
  const lastDiscrete = useAppStore((state) => state.lastDiscrete);
  const validation = useAppStore((state) => state.validation);

  const unavailable = new Set<string>();
  if (validation !== null) {
    const missing = new Set(validation.missing);
    if (missing.has('doorDriver')) unavailable.add('threeFingers');
    if (missing.has('doorPassenger')) unavailable.add('peace');
    if (missing.has('doorDriver') && missing.has('doorPassenger')) unavailable.add('fist');
  }

  return (
    <div className="cheatsheet">
      {ENTRIES.map((entry) => {
        const isActive = active === entry.id || lastDiscrete === entry.id;
        const isBlocked = unavailable.has(entry.id);
        return (
          <div
            key={entry.id}
            className={`cheat${isActive ? ' cheat--active' : ''}${isBlocked ? ' cheat--blocked' : ''}`}
            title={isBlocked ? 'Unavailable — the loaded model has no door geometry' : entry.action}
          >
            <span className="cheat__glyph" aria-hidden="true">
              {entry.glyph}
            </span>
            <span className="cheat__label">{entry.label}</span>
            <span className="cheat__action">{entry.action}</span>
          </div>
        );
      })}
    </div>
  );
}

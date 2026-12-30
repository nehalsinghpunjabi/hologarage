import { ACTIVE_GESTURES } from '../config/gesture.config';
import { useAppStore } from '../state/store';
import type { GestureId } from '../types/gesture';

/**
 * The always-visible gesture reference (FR-HUD-2, R-6).
 *
 * A first-time user gets no tutorial, so this is the entire discovery mechanism for the interface
 * (FR-CTX-1). The gesture being recognized is highlighted, which makes the sheet live feedback too.
 *
 * Only gestures in `ACTIVE_GESTURES` are listed: advertising one the app does not listen for would
 * have people practising a pose that can never work.
 */

interface Entry {
  readonly id: GestureId;
  readonly glyph: string;
  readonly label: string;
  readonly action: string;
}

const ENTRIES = (
  [
    { id: 'openPalm', glyph: '🖐', label: 'Open palm', action: 'Summon the car' },
    { id: 'pinch', glyph: '🤏', label: 'Pinch', action: 'Drag to move, twist to turn' },
    { id: 'thumbsUp', glyph: '👍', label: 'Thumbs up', action: 'Start the engine' },
    { id: 'twoPalms', glyph: '🙌', label: 'Two palms', action: 'Open or close everything' },
    { id: 'fist', glyph: '✊', label: 'Hold a fist', action: 'Put the car away' },
    { id: 'point', glyph: '☝', label: 'Point', action: 'Hover & select' },
    { id: 'peace', glyph: '✌', label: 'Peace', action: 'Passenger door' },
    { id: 'threeFingers', glyph: '🤟', label: 'Three fingers', action: 'Driver door' },
  ] satisfies Entry[]
).filter((entry) => entry.id === 'twoPalms' || ACTIVE_GESTURES.includes(entry.id));

export function GestureCheatSheet() {
  const active = useAppStore((state) => state.activeContinuous);

  return (
    <div className="cheatsheet">
      {ENTRIES.map((entry) => (
        <div key={entry.id} className={`cheat${active === entry.id ? ' cheat--active' : ''}`}>
          <span className="cheat__glyph" aria-hidden="true">
            {entry.glyph}
          </span>
          <span className="cheat__label">{entry.label}</span>
          <span className="cheat__action">{entry.action}</span>
        </div>
      ))}
      {/* CC BY 4.0 asks for this wherever the model is shown. */}
      <p className="cheatsheet__credit">
        <a
          href="https://sketchfab.com/3d-models/2015-koenigsegg-agera-rs-1909b03f6f5041aba88426a4bde560b9"
          target="_blank"
          rel="noreferrer"
        >
          Car model
        </a>{' '}
        by Ddiaz Design,{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>
        , modified
      </p>
    </div>
  );
}

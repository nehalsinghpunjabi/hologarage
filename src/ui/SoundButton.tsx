import { useAppStore } from '../state/store';

/**
 * Sound on, off, or not yet allowed (FR-AUD-1/4).
 *
 * Until the first click the browser will not play anything, and this says so. That click can land
 * anywhere; `AudioSystem` listens on the window, so this handler only has to avoid muting on the way.
 */
export function SoundButton() {
  const unlocked = useAppStore((state) => state.audioUnlocked);
  const muted = useAppStore((state) => state.muted);
  const setMuted = useAppStore((state) => state.setMuted);

  const label = !unlocked ? 'Click for sound' : muted ? 'Sound off' : 'Sound on';
  return (
    <button
      type="button"
      className="sound"
      aria-pressed={unlocked && !muted}
      onClick={() => {
        if (unlocked) setMuted(!muted);
      }}
    >
      <span aria-hidden="true">{unlocked && !muted ? '🔊' : '🔇'}</span> {label}
    </button>
  );
}

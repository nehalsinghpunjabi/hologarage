import { describe, expect, it } from 'vitest';
import { GESTURE_PARAMS } from '../config/gesture.config';
import { TwoPalms } from './TwoPalms';

const { holdMs } = GESTURE_PARAMS.twoPalms;

/** Feeds both hands' scores at 60 Hz and counts how often it fires. */
function player() {
  const gesture = new TwoPalms();
  let now = 0;
  return (left: number, right: number, ms: number): number => {
    let fires = 0;
    for (const end = now + ms; now < end; now += 1000 / 60) {
      if (gesture.update(left, right, now)) fires++;
    }
    return fires;
  };
}

describe('two open palms', () => {
  it('fires once however long the hands are held up', () => {
    expect(player()(0.9, 0.8, 5000)).toBe(1);
  });

  it('needs both hands, and needs them for a moment', () => {
    expect(player()(1, 0, 2000)).toBe(0);
    expect(player()(1, 1, holdMs * 0.8)).toBe(0);
  });

  it('does not fire again when tracking flickers', () => {
    const play = player();
    play(0.9, 0.9, 1000);
    play(0.9, 0, 100);
    expect(play(0.9, 0.9, 1000)).toBe(0);
  });

  it('fires again once a hand has been lowered', () => {
    const play = player();
    play(0.9, 0.9, 1000);
    play(0.9, 0, 500);
    expect(play(0.9, 0.9, 1000)).toBe(1);
  });
});

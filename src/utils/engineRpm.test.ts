import { describe, expect, it } from 'vitest';
import { ENGINE_SOUND } from '../config/audio.config';
import { engineRpm } from './engineRpm';

const { start, idleRpm } = ENGINE_SOUND;

describe('engineRpm', () => {
  it('cranks slowly, flares when it catches, and settles at idle', () => {
    expect(engineRpm(0.2)).toBeLessThan(300);
    expect(engineRpm(start.flareAt)).toBeCloseTo(start.flareRpm);
    expect(engineRpm(start.idleAt)).toBeCloseTo(idleRpm);
    expect(engineRpm(60)).toBeCloseTo(idleRpm);
  });

  it('has no jump big enough to click', () => {
    for (let t = 0; t < 3; t += 0.01) {
      expect(Math.abs(engineRpm(t + 0.01) - engineRpm(t))).toBeLessThan(200);
    }
  });
});

import { describe, expect, it } from 'vitest';
import {
  advanceSpring,
  clamp,
  damp,
  dampAngle,
  createSpring,
  smoothstep,
  springAtRest,
} from './damp';

/**
 * Motion primitive tests.
 *
 * The property that matters most is frame-rate independence: every controller in the app runs
 * through these, so if they depend on step size the whole application feels different on a
 * different monitor. That is asserted directly rather than assumed.
 */

describe('damp', () => {
  it('converges toward the target', () => {
    let value = 0;
    for (let i = 0; i < 200; i++) value = damp(value, 10, 6, 1 / 60);
    expect(value).toBeCloseTo(10, 4);
  });

  it('is frame-rate independent', () => {
    /* One second of simulation at 60 Hz and at 144 Hz must land in the same place. A naive
       `value += (target - value) * 0.1` fails this by a wide margin. */
    let at60 = 0;
    for (let i = 0; i < 60; i++) at60 = damp(at60, 1, 4, 1 / 60);

    let at144 = 0;
    for (let i = 0; i < 144; i++) at144 = damp(at144, 1, 4, 1 / 144);

    expect(at144).toBeCloseTo(at60, 6);
  });

  it('never overshoots', () => {
    let value = 0;
    for (let i = 0; i < 500; i++) {
      value = damp(value, 1, 30, 1 / 60);
      expect(value).toBeLessThanOrEqual(1.0000001);
    }
  });

  it('takes the shorter way around the circle', () => {
    /* Rotating from 350° to 10° must go forward 20°, not backward 340°. */
    const from = (350 * Math.PI) / 180;
    const to = (10 * Math.PI) / 180;
    const next = dampAngle(from, to, 8, 1 / 60);
    expect(next).toBeGreaterThan(from);
  });
});

describe('critically-damped spring', () => {
  it('reaches the target without overshooting', () => {
    /* Critical damping is the reason doors do not bounce past their 72° limit (FR-DOR-2). */
    const spring = createSpring(0);
    let peak = 0;
    for (let i = 0; i < 600; i++) {
      advanceSpring(spring, 1, 8, 1 / 60);
      peak = Math.max(peak, spring.value);
    }
    expect(spring.value).toBeCloseTo(1, 2);
    expect(peak).toBeLessThanOrEqual(1.02);
  });

  it('is stable at large timesteps', () => {
    /* The orchestrator clamps deltas, but a spring that diverges at 1/15 s would still be a
       latent explosion. Semi-implicit integration is what keeps this bounded. */
    const spring = createSpring(0);
    for (let i = 0; i < 200; i++) advanceSpring(spring, 1, 8, 1 / 15);
    expect(Number.isFinite(spring.value)).toBe(true);
    expect(spring.value).toBeCloseTo(1, 1);
  });

  it('reports rest so idle channels can be skipped', () => {
    const spring = createSpring(0);
    expect(springAtRest(spring, 1)).toBe(false);
    for (let i = 0; i < 600; i++) advanceSpring(spring, 1, 10, 1 / 60);
    expect(springAtRest(spring, 1)).toBe(true);
  });

  it('settles to the nearer limit from either side', () => {
    for (const [start, target] of [
      [0.3, 0],
      [0.7, 1],
    ] as const) {
      const spring = createSpring(start);
      for (let i = 0; i < 600; i++) advanceSpring(spring, target, 8, 1 / 60);
      expect(spring.value).toBeCloseTo(target, 2);
    }
  });
});

describe('helpers', () => {
  it('clamps', () => {
    expect(clamp(-1, 0, 1)).toBe(0);
    expect(clamp(2, 0, 1)).toBe(1);
    expect(clamp(0.4, 0, 1)).toBe(0.4);
  });

  it('smoothsteps with zero derivative at both edges', () => {
    expect(smoothstep(0, 1, 0)).toBe(0);
    expect(smoothstep(0, 1, 1)).toBe(1);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 6);
    /* Symmetric about the midpoint. */
    expect(smoothstep(0, 1, 0.25) + smoothstep(0, 1, 0.75)).toBeCloseTo(1, 6);
  });
});

import { describe, expect, it } from 'vitest';
import { OneEuroFilter } from './OneEuroFilter';

describe('OneEuroFilter', () => {
  it('converges after a step without overshooting', () => {
    const filter = new OneEuroFilter(1, 0.007, 1);
    let value = filter.filter(0, 0);
    for (let i = 1; i < 60; i++) value = filter.filter(1, i * 16);
    expect(value).toBeGreaterThan(0.8);
    expect(value).toBeLessThanOrEqual(1);
  });
  it('reduces noisy static input', () => {
    const filter = new OneEuroFilter(1, 0.007, 1);
    filter.filter(0, 0);
    let total = 0;
    for (let i = 1; i < 60; i++) total += Math.abs(filter.filter(i % 2 === 0 ? 0.1 : -0.1, i * 16));
    expect(total / 59).toBeLessThan(0.1);
  });
});

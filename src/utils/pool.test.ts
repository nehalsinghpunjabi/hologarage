import { describe, expect, it } from 'vitest';
import { ObjectPool } from './pool';

interface Point {
  x: number;
  y: number;
}

const factory = (): Point => ({ x: 0, y: 0 });
const reset = (p: Point): void => {
  p.x = 0;
  p.y = 0;
};

describe('ObjectPool', () => {
  it('does not allocate after warm-up in steady state', () => {
    const pool = new ObjectPool(factory, reset).warm(8);
    expect(pool.created).toBe(8);

    /* The steady-state pattern: acquire during a frame, release everything at the end.
       This is the property B-14 measures — `created` must stay flat. */
    for (let frame = 0; frame < 100; frame++) {
      const batch: Point[] = [];
      for (let i = 0; i < 8; i++) batch.push(pool.acquire());
      pool.releaseAll(batch);
    }

    expect(pool.created).toBe(8);
    expect(pool.inUse).toBe(0);
  });

  it('grows when demand exceeds the warmed size', () => {
    const pool = new ObjectPool(factory).warm(2);
    pool.acquire();
    pool.acquire();
    pool.acquire();

    expect(pool.created).toBe(3);
  });

  it('resets objects on release so acquisition never yields stale state', () => {
    const pool = new ObjectPool(factory, reset).warm(1);

    const first = pool.acquire();
    first.x = 42;
    pool.release(first);

    expect(pool.acquire()).toMatchObject({ x: 0, y: 0 });
  });

  it('empties the array passed to releaseAll', () => {
    const pool = new ObjectPool(factory, reset).warm(4);
    const batch = [pool.acquire(), pool.acquire()];

    pool.releaseAll(batch);

    expect(batch).toHaveLength(0);
    expect(pool.available).toBe(4);
  });
});

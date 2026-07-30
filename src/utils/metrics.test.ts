import { describe, expect, it } from 'vitest';
import { MetricOrder, MetricRegistry, formatBytes, formatCount, type Metric } from './metrics';

function provider(id: string, order: number, metrics: Metric[] = []) {
  return { id, label: id, order, collect: () => metrics };
}

describe('MetricRegistry', () => {
  it('sorts groups by order, not registration order', () => {
    const registry = new MetricRegistry();

    /* Registered in the order milestones will actually add them — which is not display order. */
    registry.register(provider('quality', MetricOrder.Quality));
    registry.register(provider('render', MetricOrder.Render));
    registry.register(provider('budgets', MetricOrder.Budgets));

    expect(registry.collect().map((group) => group.id)).toEqual(['render', 'quality', 'budgets']);
  });

  it('accepts a provider inserted between existing ones without renumbering', () => {
    /* This is the property that makes the overlay extensible: Milestone 6 adds tracking at
       order 20 and every other provider is untouched. */
    const registry = new MetricRegistry();
    registry.register(provider('render', MetricOrder.Render));
    registry.register(provider('quality', MetricOrder.Quality));
    registry.register(provider('tracking', MetricOrder.Tracking));

    expect(registry.collect().map((group) => group.id)).toEqual(['render', 'tracking', 'quality']);
  });

  it('unregisters cleanly for effect cleanup', () => {
    const registry = new MetricRegistry();
    const remove = registry.register(provider('render', MetricOrder.Render));

    expect(registry.size).toBe(1);
    remove();
    expect(registry.size).toBe(0);
    expect(registry.collect()).toHaveLength(0);
  });

  it('rejects a duplicate provider id', () => {
    const registry = new MetricRegistry();
    registry.register(provider('render', MetricOrder.Render));

    expect(() => registry.register(provider('render', MetricOrder.Render))).toThrow(
      /already registered/,
    );
  });

  it('collects live values on each call rather than caching', () => {
    const registry = new MetricRegistry();
    let frame = 0;
    registry.register({
      id: 'render',
      label: 'Render',
      order: MetricOrder.Render,
      collect: () => [{ id: 'frames', label: 'Frames', value: String(++frame), status: 'ok' }],
    });

    expect(registry.collect()[0]?.metrics[0]?.value).toBe('1');
    expect(registry.collect()[0]?.metrics[0]?.value).toBe('2');
  });
});

describe('metric formatting', () => {
  it('abbreviates large counts and keeps small ones exact', () => {
    expect(formatCount(842)).toBe('842');
    expect(formatCount(9999)).toBe('9,999');
    expect(formatCount(12_500)).toBe('12.5k');
    expect(formatCount(1_450_000)).toBe('1.45M');
  });

  it('formats byte sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

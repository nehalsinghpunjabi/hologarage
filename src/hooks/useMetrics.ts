import { useEffect, useState } from 'react';
import type { MetricGroup } from '../utils/metrics';
import { useServices } from './services';

/**
 * Polls the metric registry on an interval.
 *
 * Polling rather than subscribing is deliberate. Metrics originate in the frame loop, where a
 * push-based notification would mean a React update sixty times a second — exactly what
 * FR-HUD-4 forbids. An interval decouples display rate from frame rate entirely, and the
 * overlay is free to run slower than the thing it measures.
 *
 * 4 Hz is fast enough to feel live and slow enough to read: numbers that change every frame are
 * unreadable, which defeats the purpose of showing them.
 */
export function useMetrics(intervalMs = 250): readonly MetricGroup[] {
  const { metrics } = useServices();
  const [groups, setGroups] = useState<readonly MetricGroup[]>([]);

  useEffect(() => {
    const tick = (): void => {
      setGroups(metrics.collect());
    };
    tick();

    const handle = window.setInterval(tick, intervalMs);
    return () => {
      window.clearInterval(handle);
    };
  }, [metrics, intervalMs]);

  return groups;
}

import { useEffect } from 'react';
import { PANEL_MOTION } from '../config/vehicle.config';
import { useServices } from '../hooks/services';
import type { AppServices } from '../systems/services';
import type { PanelId } from '../types/vehicle';
import { PERF_STAGE_NAMES } from '../utils/perf';
import { ScriptedHandSource, stepAt } from './ScriptedHandSource';

/**
 * The performance gate session (T-15.1): open the app with `?gate`, or `?gate=600` to choose the
 * length in seconds.
 *
 * Runs the whole interaction from a scripted hand, checks that each step did what it should, and
 * leaves the result on `window.__gateReport`. Present in dev and `npm run perf` builds only.
 */
export default function GateSession() {
  const services = useServices();
  useEffect(() => runGate(services), [services]);
  return null;
}

const PANELS = Object.keys(PANEL_MOTION) as PanelId[];

interface HeapSample {
  readonly t: number;
  readonly mb: number;
}

function runGate(services: AppServices): () => void {
  const seconds = Number(new URLSearchParams(location.search).get('gate')) || 60;
  const source = new ScriptedHandSource();
  let cancelled = false;

  const checks = {
    spawned: false,
    engineRunning: false,
    moved: false,
    rotated: false,
    stayedPut: false,
    opened: false,
    closed: false,
    lossHandled: false,
    dismissed: false,
  };
  const heap: HeapSample[] = [];
  let longTasks = 0;
  let longestTask = 0;
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      longTasks++;
      longestTask = Math.max(longestTask, entry.duration);
    }
  });

  const started = performance.now();
  let warm: Record<string, string> | null = null;
  let minX = Infinity;
  let maxX = -Infinity;
  let yawAtGrab: number | null = null;
  let xAtRelease: number | null = null;

  const timer = window.setInterval(() => {
    const t = (performance.now() - started) / 1000;
    const { name } = stepAt(t);
    const { anchor, orientation } = services.vehicleNodes;

    if (services.spawn.complete) checks.spawned = true;
    if (services.engine.running) checks.engineRunning = true;
    if (name === 'grab' && anchor !== null) {
      minX = Math.min(minX, anchor.position.x);
      maxX = Math.max(maxX, anchor.position.x);
      if (maxX - minX > 0.2) checks.moved = true;
    }
    if (name === 'grab' && orientation !== null) {
      yawAtGrab ??= orientation.rotation.y;
      if (Math.abs(orientation.rotation.y - yawAtGrab) > 0.5) checks.rotated = true;
    }
    if (name === 'released' && anchor !== null && !services.anchor.grabbing) {
      if (stepAt(t - 1).name === 'released') xAtRelease ??= anchor.position.x;
      if (xAtRelease !== null) checks.stayedPut = Math.abs(anchor.position.x - xAtRelease) < 0.005;
    }
    if (name === 'opened' && PANELS.every((id) => services.panels.openingOf(id) > 0.99)) {
      checks.opened = true;
    }
    if (name === 'lost' && PANELS.every((id) => services.panels.openingOf(id) < 0.01)) {
      checks.closed = true;
    }
    if (name === 'dismissed' && !services.spawn.spawned && !services.engine.running) {
      checks.dismissed = true;
    }
    if (name === 'lost' && services.tracking.hands.every((hand) => !hand.present)) {
      checks.lossHandled = true;
    }

    /* Steady state starts after load, shader compilation and the spawn. */
    if (warm === null && t > 10) {
      services.perf.reset();
      observer.observe({ type: 'longtask' });
      warm = readMetrics(services);
    }
    if (warm !== null && t - (heap.at(-1)?.t ?? -Infinity) >= 5) heap.push({ t, mb: heapMb() });

    if (t >= seconds) {
      window.clearInterval(timer);
      observer.disconnect();
      const { stageP90, ...frame } = services.perf.snapshot();
      const report = {
        date: new Date().toISOString(),
        seconds,
        build: __DEV__ ? 'development' : 'analyze',
        viewport: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
        checks,
        frame,
        stageP90Ms: Object.fromEntries(
          PERF_STAGE_NAMES.map((stage, i) => [stage, Number(stageP90[i]?.toFixed(4))]),
        ),
        metricsWarm: warm,
        metricsEnd: readMetrics(services),
        longTasks: { count: longTasks, longestMs: longestTask },
        heapSlopeMbPerMin: slope(heap) * 60,
        heap,
      };
      (window as unknown as { __gateReport: unknown }).__gateReport = report;
      console.info('[HoloGarage] gate report', JSON.stringify(report));
    }
  }, 100);

  void source.init().then(() => {
    if (!cancelled) services.tracking.attach(source);
  });

  return () => {
    cancelled = true;
    window.clearInterval(timer);
    observer.disconnect();
    source.dispose();
  };
}

function readMetrics(services: AppServices): Record<string, string> {
  return Object.fromEntries(
    services.metrics
      .collect()
      .filter((group) => group.id !== 'gestures' || group.metrics.length > 0)
      .flatMap((group) => group.metrics.map((m) => [`${group.id}.${m.id}`, m.value] as const)),
  );
}

function heapMb(): number {
  const { memory } = performance as unknown as { memory?: { usedJSHeapSize: number } };
  return (memory?.usedJSHeapSize ?? 0) / 1024 / 1024;
}

/** Least-squares slope: a saw-tooth heap makes any two-point comparison meaningless. */
function slope(samples: readonly HeapSample[]): number {
  const n = samples.length;
  if (n < 2) return 0;
  const meanT = samples.reduce((sum, s) => sum + s.t, 0) / n;
  const meanMb = samples.reduce((sum, s) => sum + s.mb, 0) / n;
  let top = 0;
  let bottom = 0;
  for (const { t, mb } of samples) {
    top += (t - meanT) * (mb - meanMb);
    bottom += (t - meanT) ** 2;
  }
  return top / bottom;
}

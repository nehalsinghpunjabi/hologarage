import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAppStore } from '../state/store';
import { FrameOrchestrator } from './FrameOrchestrator';
import { createPerfProbe } from '../utils/perf';
import { QualityController } from './QualityController';

/* The flags as a production build sees them. Every other test runs with instrumentation on, which
   is how a live site that could never lower its quality passed the whole suite. */
beforeEach(() => {
  vi.stubGlobal('__PERF_ENABLED__', false);
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('lowers quality on a slow machine with instrumentation compiled out', () => {
  useAppStore.setState({ tier: 'balanced', userOverride: false, demotions: 0 });
  const perf = createPerfProbe();
  const orchestrator = new FrameOrchestrator(perf);
  orchestrator.register(new QualityController(perf));
  orchestrator.start();

  for (let frame = 0; frame < 300; frame++) {
    vi.advanceTimersByTime(33);
    orchestrator.tick(0.033, performance.now());
  }

  expect(useAppStore.getState().tier).toBe('performance');
});

import { probeCapabilities } from '../utils/capabilities';
import { DisposalRegistry } from '../utils/disposal';
import { createPerfProbe, type PerfProbe } from '../utils/perf';
import type { CapabilityReport } from '../types/session';

/**
 * The composition root (ARCHITECTURE.md §5.4).
 *
 * ## Why a container rather than module singletons
 *
 * Systems are plain classes with `init` / `update(dt)` / `dispose`, constructed once and held
 * here. They are not hooks and not components, so their lifetime is independent of React
 * reconciliation — a controller midway through an animation must not be destroyed and rebuilt
 * because a parent re-rendered.
 *
 * Dependencies are passed as ordinary constructor arguments. There are no decorators, no
 * reflection, and no string tokens: the container is a plain object built by a plain function.
 * That is enough to get the two properties that matter — every system's dependencies are
 * visible in its signature, and a test can construct one with fakes — without importing a
 * framework to achieve them.
 *
 * The alternative, module-level singletons (`import { perfProbe } from '...'`), was rejected:
 * singletons cannot be disposed, cannot be substituted in tests, and make construction order
 * implicit and unobservable.
 *
 * ## Growth
 *
 * Later milestones extend `AppServices` in place: the tracking source (M6), gesture evaluator
 * (M7), vehicle loader (M8), controllers (M11–M13), audio engine (M9). Each is constructed
 * here, registered with the disposal registry at construction, and torn down in reverse order.
 */
export interface AppServices {
  /** Frame instrumentation. A no-op implementation in production builds. */
  readonly perf: PerfProbe;
  /** Root disposal scope. Every resource registers here or in a child scope. */
  readonly disposal: DisposalRegistry;
  /** Platform probe results, resolved once at startup. */
  readonly capabilities: CapabilityReport;
  dispose: () => void;
}

export function createAppServices(): AppServices {
  const disposal = new DisposalRegistry('app');

  /* The probe runs first: every later service assumes its results, and it is cheap and
     synchronous. It creates and immediately releases a WebGL context internally. */
  const capabilities = probeCapabilities();

  const perf = createPerfProbe();
  disposal.addFn(() => {
    perf.reset();
  }, 'perfProbe');

  return {
    perf,
    disposal,
    capabilities,
    dispose: () => {
      const failures = disposal.dispose();
      for (const failure of failures) {
        console.error(`[HoloGarage] disposal failed for "${failure.label}"`, failure.error);
      }
    },
  };
}

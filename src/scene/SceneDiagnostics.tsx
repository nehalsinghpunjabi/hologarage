import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { useServices } from '../hooks/services';
import { RenderStatsSystem } from '../systems/RenderStatsSystem';
import {
  createBudgetMetricProvider,
  createQualityMetricProvider,
  createRenderMetricProvider,
} from '../systems/sceneMetrics';

/**
 * Wires renderer-dependent instrumentation into the orchestrator and the metric registry.
 *
 * These cannot be built in the composition root because they need the WebGL context, which only
 * exists inside the canvas. Constructing them here and registering them into the orchestrator
 * keeps their execution order deterministic regardless — the ordered list in
 * `FrameOrchestrator`, not the mount point, decides when they run.
 */
export function SceneDiagnostics() {
  const gl = useThree((state) => state.gl);
  const { orchestrator, metrics, perf } = useServices();

  useEffect(() => {
    const stats = new RenderStatsSystem(gl);
    const unregisterSystem = orchestrator.register(stats);
    const unregisterProviders = [
      metrics.register(createRenderMetricProvider(perf, stats)),
      metrics.register(createQualityMetricProvider(gl)),
      metrics.register(createBudgetMetricProvider(perf, stats)),
    ];

    /* AV-2 verification, development only.
     *
     * R3F stops rendering automatically once any `useFrame` subscriber declares a priority
     * above zero, on the assumption that subscriber renders instead. `EffectComposer` is that
     * subscriber. If the assumption ever breaks — an upstream change, a composer that fails to
     * mount — the symptom is a black canvas with no error at all, which is a genuinely
     * expensive thing to debug. Draw calls stuck at zero says it immediately. */
    let assertion: number | undefined;
    if (__DEV__) {
      assertion = window.setTimeout(() => {
        if (stats.stats.drawCalls === 0) {
          console.error(
            '[HoloGarage] AV-2: no draw calls recorded after 3 s. Nothing is rendering — ' +
              'check that EffectComposer is mounted and owns the render at priority 1.',
          );
        } else {
          console.info(
            `[HoloGarage] AV-2 verified: ${stats.stats.drawCalls} draw calls/frame, ` +
              `${stats.stats.triangles} triangles. Orchestrator at priority 0, composer renders at 1.`,
          );
        }
      }, 3000);
    }

    return () => {
      if (assertion !== undefined) window.clearTimeout(assertion);
      for (const unregister of unregisterProviders) unregister();
      unregisterSystem();
      stats.dispose();
    };
  }, [gl, orchestrator, metrics, perf]);

  return null;
}

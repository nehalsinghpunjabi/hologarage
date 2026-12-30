import { ACTIVE_GESTURES, GESTURE_PARAMS } from '../config/gesture.config';
import type { GestureSystem } from '../gestures/GestureSystem';
import type { IntentSystem } from '../intent/IntentSystem';
import type { TrackingSignals } from '../perception/TrackingSignals';
import { useAppStore } from '../state/store';
import {
  MetricOrder,
  formatCount,
  formatMs,
  type Metric,
  type MetricProvider,
  type MetricStatus,
} from '../utils/metrics';

/**
 * Gesture and intent metrics for the developer overlay.
 *
 * This is the extension point ADR-14 exists for: the overlay renders whatever is registered and
 * gains gesture confidence, tracking latency and intent counts without a single edit to
 * `DevOverlay.tsx` — and without `ui/` needing an import path into `gestures/`, which the layer
 * graph forbids.
 */
export function createGestureMetricProvider(
  gestures: GestureSystem,
  intents: IntentSystem,
  tracking: TrackingSignals,
): MetricProvider {
  /* Allocated once. `collect` runs a few times a second, but keeping the shape stable avoids
     churning the array on every poll. */
  const baseline = intents.allocated;

  return {
    id: 'gestures',
    label: 'Gestures',
    order: MetricOrder.Gestures,
    collect(): Metric[] {
      const state = gestures.state;
      /* Read at collect time, not subscribed: the overlay polls, and a store subscription here
         would pull a cold value into a hot path for no benefit. */
      const trackingSource = useAppStore.getState().trackingSource;

      const metrics: Metric[] = [
        {
          id: 'active',
          label: 'Active',
          value: state.active ?? '—',
          status: state.active === null ? 'neutral' : 'ok',
          detail:
            state.active === null
              ? 'no gesture above threshold'
              : `confidence ${state.activeConfidence.toFixed(2)} · magnitude ${state.activeMagnitude.toFixed(3)}`,
        },
        {
          id: 'last-discrete',
          label: 'Last fired',
          value: state.lastDiscrete ?? '—',
          status: 'neutral',
          detail:
            state.lastDiscrete === null
              ? 'none this session'
              : `at ${formatMs(state.lastDiscreteAt, 0)}`,
        },
        {
          id: 'hands',
          label: 'Hands',
          value: String(tracking.handCount),
          status: tracking.handCount > 0 ? 'ok' : 'neutral',
          detail: `${tracking.confidence} confidence · ${tracking.status}`,
        },
        {
          id: 'tracking-source',
          label: 'Inference',
          /* Which path actually won, named in full. "worker" vs "main" is the difference between
             inference off the render thread and inference competing with it, so a silent
             downgrade is exactly the thing that must never look like success (ADR-2). */
          value:
            trackingSource === null
              ? 'not selected'
              : trackingSource === 'worker'
                ? 'WORKER'
                : 'MAIN_THREAD_FALLBACK',
          status:
            trackingSource === 'worker' ? 'ok' : trackingSource === null ? 'neutral' : 'warning',
          detail:
            trackingSource === 'worker'
              ? 'off the render thread'
              : trackingSource === null
                ? 'awaiting camera — the source is chosen after the stream opens'
                : 'worker unavailable; inference shares the render thread',
        },
        {
          id: 'sample-age',
          label: 'Sample age',
          value: formatMs(tracking.sampleAge, 1),
          /* Sample age is the honest measure of perceived input latency (B-4/B-5). */
          status: ageStatus(tracking.sampleAge),
          detail: `inference ${tracking.inferenceHz.toFixed(1)} Hz`,
        },
        {
          id: 'intents',
          label: 'Intents',
          value: formatCount(intents.lastFrameCount),
          status: 'neutral',
          detail: 'dispatched last frame',
        },
        {
          id: 'intent-alloc',
          label: 'Intent objects',
          value: formatCount(intents.allocated),
          /* B-14: the pool is warmed at construction, so this must never rise afterwards. */
          status: intents.allocated > baseline ? 'warning' : 'ok',
          detail:
            intents.allocated > baseline ? 'pool grew — queue is allocating' : 'flat since warm-up',
        },
      ];

      /* Per-gesture confidences, so a recognizer that never crosses its threshold is visible
         rather than merely absent. */
      for (const id of ACTIVE_GESTURES) {
        /* Whichever hand is making it; slot 0 is always the left. */
        const confidence = Math.max(
          gestures.evaluatorFor(0).confidenceOf(id),
          gestures.evaluatorFor(1).confidenceOf(id),
        );
        metrics.push({
          id: `confidence-${id}`,
          label: id,
          value: confidence.toFixed(2),
          status: confidence >= GESTURE_PARAMS[id].detectionThreshold ? 'ok' : 'neutral',
        });
      }

      return metrics;
    },
  };
}

function ageStatus(age: number): MetricStatus {
  if (age > 200) return 'failure';
  if (age > 100) return 'warning';
  return 'ok';
}

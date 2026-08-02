import { GESTURE_PARAMS, GESTURE_PRIORITY } from '../config/gesture.config';
import type { GestureSystem } from '../gestures/GestureSystem';
import type { IntentSystem } from '../intent/IntentSystem';
import type { TrackingSignals } from '../perception/TrackingSignals';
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
      const evaluator = gestures.evaluatorFor(0);
      const state = gestures.state;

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
      for (const id of GESTURE_PRIORITY) {
        const confidence = evaluator.confidenceOf(id);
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
  if (age > 100) return 'warning';
  if (age > 200) return 'failure';
  return 'ok';
}

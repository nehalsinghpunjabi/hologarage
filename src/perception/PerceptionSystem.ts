import { CONFIDENCE_BANDS, TRACKING_CONFIG } from '../config/tracking.config';
import { useAppStore } from '../state/store';
import type { FrameSystem } from '../types/system';
import type { ConfidenceBand, TrackingStatus } from '../types/tracking';
import { buildPalmFrame } from './PalmFrameBuilder';
import { SampleBuffer } from './SampleBuffer';
import type { HandTrackingSource, TrackingSample } from './contracts';
import type { TrackingSignals } from './TrackingSignals';

/**
 * Reconstructs hand frames at render cadence and publishes tracking state.
 *
 * ## Store discipline (ADR-3, FR-HUD-4)
 *
 * Continuous values — landmark positions, palm frames, sample age — are **hot** and never reach
 * the store; they go into `TrackingSignals`, which the telemetry flush samples at 10 Hz.
 *
 * The discrete values that do belong in cold state (status, hand count, confidence band) are
 * written **only when they change**. Zustand notifies every subscriber on each `set`, so an
 * unconditional write costs a store notification and a selector pass for every subscribed
 * component sixty times a second — to publish a value that changes a handful of times a session.
 */
export class PerceptionSystem implements FrameSystem {
  readonly id = 'perception' as const;
  readonly samples = new SampleBuffer();

  readonly #signals: TrackingSignals;
  #lastSample = 0;
  #inferenceHz = 0;
  #unsubscribe: () => void;

  /* Mirrors of the last values pushed to the store, so a write happens only on a real change. */
  #publishedStatus: TrackingStatus | null = null;
  #publishedCount = -1;
  #publishedConfidence: ConfidenceBand | null = null;

  constructor(source: HandTrackingSource, signals: TrackingSignals) {
    this.#signals = signals;
    this.#unsubscribe = source.onSample((sample) => {
      this.#receive(sample);
    });
  }

  update(): void {
    const now = performance.now();
    const hands = this.samples.reconstruct(now);

    let count = 0;
    let bestConfidence = 0;
    for (let i = 0; i < hands.length; i++) {
      const hand = hands[i]!;
      if (!hand.present) continue;
      count++;
      if (hand.confidence > bestConfidence) bestConfidence = hand.confidence;
      buildPalmFrame(hand);
    }

    const age = this.#lastSample === 0 ? 0 : now - this.#lastSample;
    const status: TrackingStatus =
      count > 0 ? 'tracking' : age <= TRACKING_CONFIG.lossGraceMs ? 'ready' : 'lost';
    const confidence: ConfidenceBand = count === 0 ? 'none' : this.#band(bestConfidence);

    /* Hot: free to write every frame, sampled by the telemetry flush. */
    this.#signals.inferenceHz = this.#inferenceHz;
    this.#signals.sampleAge = Math.max(0, age);
    this.#signals.handCount = count;
    this.#signals.confidence = confidence;
    this.#signals.status = status;

    /* Cold: only on change. */
    if (status !== this.#publishedStatus) {
      this.#publishedStatus = status;
      useAppStore.getState().setTrackingStatus(status);
    }
    if (count !== this.#publishedCount || confidence !== this.#publishedConfidence) {
      this.#publishedCount = count;
      this.#publishedConfidence = confidence;
      useAppStore.getState().setHandPresence(count, confidence);
    }
  }

  dispose(): void {
    this.#unsubscribe();
  }

  #receive(sample: TrackingSample): void {
    this.samples.push(sample);
    const elapsed = sample.timestamp - this.#lastSample;
    this.#inferenceHz = elapsed > 0 ? 1000 / elapsed : this.#inferenceHz;
    this.#lastSample = sample.timestamp;
  }

  #band(value: number): ConfidenceBand {
    if (value >= CONFIDENCE_BANDS.strong) return 'strong';
    if (value >= CONFIDENCE_BANDS.good) return 'good';
    return 'low';
  }
}

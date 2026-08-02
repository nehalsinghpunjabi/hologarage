import type { ConfidenceBand, TrackingStatus } from '../types/tracking';
import type { Hertz, Milliseconds } from '../types/units';

/**
 * Hot tracking values, shared between the producer and the telemetry flush (ADR-3).
 *
 * `PerceptionSystem` produces these every frame; `TelemetrySystem` copies them into the store at
 * 10 Hz. The indirection exists because the two systems are constructed at different times —
 * telemetry at startup, perception only once a camera stream opens — and because it restores a
 * property that had been lost: **exactly one system writes telemetry to the store.**
 *
 * Writing directly from perception meant three unconditional `set` calls per frame. Zustand
 * notifies every subscriber on every `set`, so that was ~180 wakeups a second, and because
 * `sampleAge` changes on every frame it also defeated the 10 Hz throttle that FR-HUD-4 requires.
 *
 * This is a plain mutable record, not store state. Nothing here may become React-reactive.
 */
export interface TrackingSignals {
  inferenceHz: Hertz;
  sampleAge: Milliseconds;
  handCount: number;
  confidence: ConfidenceBand;
  status: TrackingStatus;
}

export function createTrackingSignals(): TrackingSignals {
  return {
    inferenceHz: 0,
    sampleAge: 0,
    handCount: 0,
    confidence: 'none',
    status: 'initializing',
  };
}

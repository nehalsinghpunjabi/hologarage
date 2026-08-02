import { GESTURE_PARAMS, GESTURE_PRIORITY, GESTURE_SMOOTHING } from '../config/gesture.config';
import type { GestureId, GestureScore, GestureState } from '../types/gesture';
import type { ReadonlyHandFrame } from '../types/tracking';
import type { Milliseconds } from '../types/units';
import type { GestureRecognizer } from './GestureRegistry';

/**
 * Arbitration and temporal gating (ADR-6, FR-REC-4/6/7).
 *
 * All temporal logic lives here rather than inside recognizers. Hold windows, hysteresis and
 * cooldowns are the same problem for every gesture; solving them per-recognizer would mean eight
 * copies to tune, eight chances to get it wrong, and eight stateful recognizers that could no
 * longer be tested as pure functions.
 *
 * One instance owns one hand. Nothing is shared at module scope, so a second hand (FR-TRK-1)
 * gets its own independent timers rather than quietly interfering with the first.
 */

/** Rank lookup, precomputed so tie-breaks do not scan the priority list every frame. */
const PRIORITY_RANK: Record<string, number> = {};
for (let i = 0; i < GESTURE_PRIORITY.length; i++) {
  PRIORITY_RANK[GESTURE_PRIORITY[i]!] = i;
}

function emptyScores(): Record<GestureId, number> {
  const record = {} as Record<GestureId, number>;
  for (const id of GESTURE_PRIORITY) record[id] = 0;
  return record;
}

/**
 * Fire timestamps start in the infinite past, not at zero.
 *
 * Initializing to 0 puts every gesture in cooldown from session start: `now - 0 >= cooldownMs`
 * is false until `cooldownMs` has elapsed, so the *first* open palm of a session was suppressed
 * for 1.5 s — a cooldown for a firing that never happened.
 */
function neverFired(): Record<GestureId, number> {
  const record = {} as Record<GestureId, number>;
  for (const id of GESTURE_PRIORITY) record[id] = Number.NEGATIVE_INFINITY;
  return record;
}

export class GestureEvaluator {
  readonly state: GestureState = {
    active: null,
    activeConfidence: 0,
    activeMagnitude: 0,
    lastDiscrete: null,
    lastDiscreteAt: 0,
  };

  /* Instance-owned scratch and per-gesture tables, allocated once. The evaluate path only reads
     and writes existing slots (NFR-PRF-2, B-14). */
  readonly #score: GestureScore = { confidence: 0, magnitude: 0 };
  readonly #smoothed = emptyScores();
  readonly #magnitude = emptyScores();
  readonly #lastFiredAt = neverFired();
  #seeded = false;

  #candidate: GestureId | null = null;
  #candidateSince: Milliseconds = 0;
  /**
   * Edge-trigger latch. A discrete gesture fires once when it becomes the winner and holds long
   * enough; it cannot fire again until it stops winning and returns (FR-REC-7).
   */
  #armed = true;

  evaluate(
    hand: ReadonlyHandFrame,
    recognizers: readonly GestureRecognizer[],
    now: Milliseconds,
  ): GestureState {
    this.#scoreAll(hand, recognizers);

    const winner = this.#arbitrate(recognizers);
    if (winner === null) {
      this.state.active = null;
      this.state.activeConfidence = 0;
      this.state.activeMagnitude = 0;
      this.#candidate = null;
      this.#armed = true;
      return this.state;
    }

    this.state.active = winner.id;
    this.state.activeConfidence = this.#smoothed[winner.id];
    /* The winner's magnitude, looked up by id. Reading the shared scratch after the scoring loop
       reports whichever recognizer ran last — which made pinch strength report the wrist-roll
       angle instead. */
    this.state.activeMagnitude = this.#magnitude[winner.id];

    if (winner.kind === 'continuous') return this.state;

    if (this.#candidate !== winner.id) {
      this.#candidate = winner.id;
      this.#candidateSince = now;
      this.#armed = true;
      return this.state;
    }

    const params = GESTURE_PARAMS[winner.id];
    const heldLongEnough = now - this.#candidateSince >= params.holdMs;
    /* Cooldown is per gesture. A shared timestamp lets one gesture's cooldown delay a different
       one — after an open palm, a peace sign would be swallowed for up to 1.5 s. */
    const cooledDown = now - this.#lastFiredAt[winner.id] >= params.cooldownMs;

    if (this.#armed && heldLongEnough && cooledDown) {
      this.state.lastDiscrete = winner.id;
      this.state.lastDiscreteAt = now;
      this.#lastFiredAt[winner.id] = now;
      this.#armed = false;
    }

    return this.state;
  }

  /** Clears timers and history, so a hold spanning a tracking loss cannot fire on reacquisition. */
  reset(): void {
    this.state.active = null;
    this.state.activeConfidence = 0;
    this.state.activeMagnitude = 0;
    this.#candidate = null;
    this.#armed = true;
    this.#seeded = false;
    for (const id of GESTURE_PRIORITY) {
      this.#smoothed[id] = 0;
      this.#magnitude[id] = 0;
    }
  }

  /** Smoothed confidence for one gesture. Exposed for diagnostics and the developer overlay. */
  confidenceOf(id: GestureId): number {
    return this.#smoothed[id];
  }

  /**
   * Latest magnitude for one recognizer, regardless of whether it won arbitration.
   *
   * This is how channels are consumed: the manipulation system reads `magnitudeOf('wristRoll')`
   * and differences it, without wrist roll ever needing to be the active gesture.
   */
  magnitudeOf(id: GestureId): number {
    return this.#magnitude[id];
  }

  #scoreAll(hand: ReadonlyHandFrame, recognizers: readonly GestureRecognizer[]): void {
    for (let i = 0; i < recognizers.length; i++) {
      const recognizer = recognizers[i]!;
      recognizer.evaluate(hand, this.#score);

      /* Seed on the first frame rather than easing up from zero, which would delay every first
         recognition by the smoothing time constant. */
      const previous = this.#seeded ? this.#smoothed[recognizer.id] : this.#score.confidence;
      this.#smoothed[recognizer.id] =
        previous + (this.#score.confidence - previous) * GESTURE_SMOOTHING.confidenceAlpha;
      this.#magnitude[recognizer.id] = this.#score.magnitude;
    }
    this.#seeded = true;
  }

  /**
   * Single-winner arbitration with incumbent hysteresis (FR-REC-6).
   *
   * An active gesture keeps winning while it stays above its **own** release threshold, even if
   * a rival scores marginally higher. Comparing raw confidence alone would drop a perfectly
   * valid held gesture the moment a neighbour edged past it — the exact flicker hysteresis
   * exists to prevent.
   */
  #arbitrate(recognizers: readonly GestureRecognizer[]): GestureRecognizer | null {
    const activeId = this.state.active;
    let incumbent: GestureRecognizer | null = null;

    if (
      activeId !== null &&
      this.#smoothed[activeId] >= GESTURE_PARAMS[activeId].releaseThreshold
    ) {
      for (let i = 0; i < recognizers.length; i++) {
        if (recognizers[i]!.id === activeId) {
          incumbent = recognizers[i]!;
          break;
        }
      }
    }

    let best: GestureRecognizer | null = null;
    let bestValue = 0;

    for (let i = 0; i < recognizers.length; i++) {
      const recognizer = recognizers[i]!;
      /* Channels are measured but never compete (see `GestureKind`). */
      if (recognizer.kind === 'channel') continue;

      const value = this.#smoothed[recognizer.id];
      /* A challenger must clear its own detection threshold — the higher bar. */
      if (value < GESTURE_PARAMS[recognizer.id].detectionThreshold) continue;

      if (
        best === null ||
        value > bestValue ||
        (value === bestValue && PRIORITY_RANK[recognizer.id]! < PRIORITY_RANK[best.id]!)
      ) {
        best = recognizer;
        bestValue = value;
      }
    }

    if (incumbent === null) return best;
    if (best === null || best.id === incumbent.id) return incumbent;

    /* A challenger displaces the incumbent only by scoring strictly higher. */
    return bestValue > this.#smoothed[incumbent.id] ? best : incumbent;
  }
}

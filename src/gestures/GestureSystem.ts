import { useAppStore } from '../state/store';
import type { GestureId, GestureState } from '../types/gesture';
import type { FrameSystem } from '../types/system';
import type { HandFrame } from '../types/tracking';
import { GestureEvaluator } from './GestureEvaluator';
import { TwoPalms } from './TwoPalms';
import { activeGestureRegistry, type GestureRecognizer } from './GestureRegistry';

/** Anything that can supply the current reconstructed hands — in practice `PerceptionSystem`. */
export interface HandSource {
  readonly hands: readonly HandFrame[];
}

/**
 * Runs gesture evaluation for every tracked hand (FRAME_ORDER stage `gestures`).
 *
 * One evaluator per hand. Sharing a single evaluator across both would mean one hand's hold
 * timer, cooldowns and hysteresis state applied to the other's gestures — two hands would fight
 * over one latch (FR-TRK-1).
 *
 * A hand that stops being tracked has its evaluator reset, so a gesture held at the moment
 * tracking was lost cannot fire when the hand is reacquired seconds later.
 */
export class GestureSystem implements FrameSystem {
  readonly id = 'gestures' as const;

  readonly #source: HandSource;
  readonly #recognizers: readonly GestureRecognizer[];
  readonly #evaluators: GestureEvaluator[] = [];
  readonly #wasPresent: boolean[] = [];
  readonly #twoPalms = new TwoPalms();

  /**
   * The dominant hand's gesture state, mutated in place each frame.
   *
   * Read by the intent stage. Returning a fresh object would allocate every frame in the hot
   * path, which is exactly what NFR-PRF-2 forbids.
   */
  readonly state: GestureState = {
    active: null,
    activeConfidence: 0,
    activeMagnitude: 0,
    lastDiscrete: null,
    lastDiscreteAt: 0,
  };

  /* Mirrors of what has been published, so cold state is written only on change (ADR-3). */
  #publishedDiscreteAt = -1;
  #publishedContinuous: GestureId | null = null;

  constructor(
    source: HandSource,
    recognizers: readonly GestureRecognizer[] = activeGestureRegistry,
  ) {
    this.#source = source;
    this.#recognizers = recognizers;
  }

  /** The evaluator for a hand index, created on first use. */
  evaluatorFor(index: number): GestureEvaluator {
    let evaluator = this.#evaluators[index];
    if (evaluator === undefined) {
      evaluator = new GestureEvaluator();
      this.#evaluators[index] = evaluator;
    }
    return evaluator;
  }

  update(): void {
    const now = performance.now();
    const hands = this.#source.hands;

    let dominant: GestureState | null = null;

    for (let i = 0; i < hands.length; i++) {
      const hand = hands[i]!;
      const evaluator = this.evaluatorFor(i);

      if (!hand.present) {
        if (this.#wasPresent[i] === true) evaluator.reset();
        this.#wasPresent[i] = false;
        continue;
      }
      this.#wasPresent[i] = true;

      const state = evaluator.evaluate(hand, this.#recognizers, now);
      /* Only ever forward in time. Each hand remembers its own last gesture, and copying whichever hand
         is stronger right now replayed old ones each time the lead changed. */
      if (state.lastDiscrete !== null && state.lastDiscreteAt > this.state.lastDiscreteAt) {
        this.state.lastDiscrete = state.lastDiscrete;
        this.state.lastDiscreteAt = state.lastDiscreteAt;
      }
      /* The hand with the strongest active gesture drives cold state. Publishing both would
         make "current gesture" ambiguous in the HUD for no benefit at this milestone. */
      if (dominant === null || state.activeConfidence > dominant.activeConfidence) {
        dominant = state;
      }
    }

    if (this.#twoPalms.update(this.#openness(0), this.#openness(1), now)) {
      this.state.lastDiscrete = 'twoPalms';
      this.state.lastDiscreteAt = now;
    }

    this.#publish(dominant);
  }

  #openness(index: number): number {
    return this.#source.hands[index]?.present === true
      ? this.evaluatorFor(index).confidenceOf('openPalm')
      : 0;
  }

  #publish(state: GestureState | null): void {
    /* Copy into the shared record rather than aliasing an evaluator's own state, which the
       evaluator will overwrite next frame. */
    this.state.active = this.#twoPalms.active ? 'twoPalms' : (state?.active ?? null);
    this.state.activeConfidence = state?.activeConfidence ?? 0;
    this.state.activeMagnitude = state?.activeMagnitude ?? 0;

    const store = useAppStore.getState();

    if (this.state.active !== this.#publishedContinuous) {
      this.#publishedContinuous = this.state.active;
      store.setActiveContinuous(this.state.active);
    }

    if (this.state.lastDiscrete === null) return;
    if (this.state.lastDiscreteAt === this.#publishedDiscreteAt) return;

    this.#publishedDiscreteAt = this.state.lastDiscreteAt;
    store.setLastDiscrete(this.state.lastDiscrete, this.state.lastDiscreteAt);
  }
}

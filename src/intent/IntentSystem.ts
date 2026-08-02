import type { GestureState } from '../types/gesture';
import type { Intent } from '../types/intent';
import type { FrameSystem } from '../types/system';
import { IntentQueue } from './IntentQueue';
import { IntentResolver } from './IntentResolver';

/** Anything supplying the frame's gesture state — in practice `GestureSystem`. */
export interface GestureStateSource {
  readonly state: GestureState;
}

/**
 * Resolves gesture state into intents and drains them (FRAME_ORDER stage `intent`).
 *
 * This is the seam described in ARCHITECTURE.md §1.2: everything upstream knows about hands and
 * nothing downstream does. A voice or WebXR modality would emit into the same queue and every
 * consumer would work unchanged.
 *
 * Consumers register with `subscribe`. Until the vehicle systems exist (Milestones 9–13) the
 * queue drains to nothing, which is deliberate — the pipeline runs end to end from this
 * milestone so its cost and allocation behaviour are measurable now rather than discovered later.
 */
export class IntentSystem implements FrameSystem {
  readonly id = 'intent' as const;

  readonly queue = new IntentQueue();
  readonly #resolver = new IntentResolver();
  readonly #source: GestureStateSource;
  readonly #consumers: ((intent: Intent) => void)[] = [];
  /* Bound once so draining does not allocate a closure per frame. */
  readonly #dispatch = (intent: Intent): void => {
    for (let i = 0; i < this.#consumers.length; i++) {
      this.#consumers[i]!(intent);
    }
  };

  #lastCount = 0;

  constructor(source: GestureStateSource) {
    this.#source = source;
  }

  /** Registers a consumer and returns its unsubscribe function. */
  subscribe(consumer: (intent: Intent) => void): () => void {
    this.#consumers.push(consumer);
    return () => {
      const index = this.#consumers.indexOf(consumer);
      if (index >= 0) this.#consumers.splice(index, 1);
    };
  }

  /** Intents dispatched on the most recent frame. Surfaced in the developer overlay. */
  get lastFrameCount(): number {
    return this.#lastCount;
  }

  /** Total intent objects ever constructed. Flat in steady state (B-14). */
  get allocated(): number {
    return this.queue.allocated;
  }

  update(): void {
    this.#resolver.resolve(this.#source.state, this.queue);
    this.#lastCount = this.queue.size;
    this.queue.drain(this.#dispatch);
  }

  reset(): void {
    this.#resolver.reset();
    this.queue.clear();
  }
}

/**
 * Object pooling (T-4.13, ARCHITECTURE.md §13.2).
 *
 * NFR-PRF-2 forbids allocation in the hot path, and B-14 makes that measurable: no allocation
 * bars in the DevTools allocation timeline during steady state. Anything created per frame —
 * intents, raycast results, gesture scores — comes from a pool warmed at startup.
 *
 * The pool tracks how many objects it has ever created, which is what makes the constraint
 * testable: after warm-up, `created` must not increase.
 */
export class ObjectPool<T> {
  readonly #free: T[] = [];
  readonly #factory: () => T;
  readonly #reset: ((item: T) => void) | undefined;
  #created = 0;
  #inUse = 0;

  constructor(factory: () => T, reset?: (item: T) => void) {
    this.#factory = factory;
    this.#reset = reset;
  }

  /** Total objects ever constructed. Must stay flat after warm-up in steady state. */
  get created(): number {
    return this.#created;
  }

  get available(): number {
    return this.#free.length;
  }

  get inUse(): number {
    return this.#inUse;
  }

  /** Pre-allocates `count` objects so the first frames do not allocate. */
  warm(count: number): this {
    for (let i = this.#free.length; i < count; i++) {
      this.#free.push(this.#createOne());
    }
    return this;
  }

  acquire(): T {
    this.#inUse++;
    const item = this.#free.pop();
    return item ?? this.#createOne();
  }

  release(item: T): void {
    this.#reset?.(item);
    this.#free.push(item);
    this.#inUse--;
  }

  /**
   * Releases everything acquired since the last call.
   *
   * The per-frame usage pattern is "acquire freely, release all at end of frame", which suits
   * an intent queue far better than tracking individual ownership: the queue is drained once,
   * in a known place, in the fixed system order.
   */
  releaseAll(items: T[]): void {
    for (let i = 0; i < items.length; i++) {
      this.release(items[i]!);
    }
    items.length = 0;
  }

  #createOne(): T {
    this.#created++;
    return this.#factory();
  }
}

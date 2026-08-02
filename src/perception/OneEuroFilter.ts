/** Allocation-free scalar One Euro filter. One instance is retained for each landmark component. */
export class OneEuroFilter {
  #initialized = false;
  #value = 0;
  #derivative = 0;
  #time = 0;
  readonly #minCutoff: number;
  readonly #beta: number;
  readonly #derivativeCutoff: number;
  constructor(minCutoff: number, beta: number, derivativeCutoff: number) {
    this.#minCutoff = minCutoff;
    this.#beta = beta;
    this.#derivativeCutoff = derivativeCutoff;
  }
  filter(value: number, nowMs: number): number {
    if (!this.#initialized) {
      this.#initialized = true;
      this.#value = value;
      this.#time = nowMs;
      return value;
    }
    const dt = Math.max((nowMs - this.#time) / 1000, 1 / 240);
    this.#time = nowMs;
    const derivative = (value - this.#value) / dt;
    this.#derivative = this.#smooth(
      derivative,
      this.#derivative,
      this.#alpha(this.#derivativeCutoff, dt),
    );
    this.#value = this.#smooth(
      value,
      this.#value,
      this.#alpha(this.#minCutoff + this.#beta * Math.abs(this.#derivative), dt),
    );
    return this.#value;
  }
  reset(): void {
    this.#initialized = false;
  }
  #alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  #smooth(value: number, previous: number, alpha: number): number {
    return alpha * value + (1 - alpha) * previous;
  }
}

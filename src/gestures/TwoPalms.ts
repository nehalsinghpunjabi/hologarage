import { GESTURE_PARAMS } from '../config/gesture.config';
import type { Milliseconds, Normalized } from '../types/units';

/**
 * Both hands open at once.
 *
 * The only gesture that needs two hands, so it cannot be a recognizer, which sees one. It reads the
 * open-palm score each hand already has.
 *
 * Fires once per showing. A single missed frame does not count as lowering a hand; otherwise a flicker
 * in tracking would fire it again and shut everything that had just opened.
 */
const RELEASE_MS = 250;

export class TwoPalms {
  #since: Milliseconds | null = null;
  #lastSeen: Milliseconds = Number.NEGATIVE_INFINITY;
  #fired = false;

  get active(): boolean {
    return this.#since !== null;
  }

  /** @returns true on the one frame the gesture fires. */
  update(left: Normalized, right: Normalized, now: Milliseconds): boolean {
    const { detectionThreshold, releaseThreshold, holdMs } = GESTURE_PARAMS.twoPalms;
    const weaker = Math.min(left, right);

    if (weaker >= (this.#since === null ? detectionThreshold : releaseThreshold)) {
      this.#since ??= now;
      this.#lastSeen = now;
    } else if (now - this.#lastSeen > RELEASE_MS) {
      this.#since = null;
      this.#fired = false;
    }

    if (this.#since === null || this.#fired || now - this.#since < holdMs) return false;
    this.#fired = true;
    return true;
  }
}

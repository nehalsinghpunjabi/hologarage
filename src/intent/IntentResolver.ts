import type { GestureState } from '../types/gesture';
import type { Milliseconds } from '../types/units';
import type { IntentQueue } from './IntentQueue';

/**
 * The seam between recognition and behaviour (ARCHITECTURE.md §1.2, FR-GST-15).
 *
 * The resolver knows what a gesture *means*; recognizers know only what a hand is doing. That
 * separation is what lets Milestone 7 add a gesture without touching the vehicle, and Milestones
 * 11–13 add vehicle behaviour without touching recognizers.
 *
 * ## Edge detection
 *
 * `GestureState.lastDiscrete` is a sticky event record — it holds the most recent discrete
 * gesture indefinitely, and the evaluator never clears it. Reading it directly therefore emits
 * the same intent on **every subsequent frame**: a single open palm produced a `SPAWN_VEHICLE`
 * sixty times a second, forever.
 *
 * The resolver remembers the timestamp it last acted on and reacts only when it changes, which
 * is what makes one gesture occurrence produce exactly one intent.
 */
export class IntentResolver {
  /** Timestamp of the last discrete gesture this resolver has already acted on. */
  #handledAt: Milliseconds = -1;

  resolve(gesture: GestureState, queue: IntentQueue): void {
    const { lastDiscrete, lastDiscreteAt } = gesture;
    if (lastDiscrete === null || lastDiscreteAt === this.#handledAt) return;
    this.#handledAt = lastDiscreteAt;

    switch (lastDiscrete) {
      case 'openPalm':
        queue.spawnVehicle();
        break;
      case 'fist':
        queue.dismissVehicle();
        break;
      case 'twoPalms':
        queue.togglePanels();
        break;
      case 'thumbsUp':
        queue.startEngine();
        break;
      case 'peace':
        /* FR-GST-6. The door controller lands in Milestone 11; the intent is correct now. */
        queue.setDoorTarget('doorPassenger', 1);
        break;
      case 'threeFingers':
        /* FR-GST-7. */
        queue.setDoorTarget('doorDriver', 1);
        break;
      /* Continuous gestures never appear here — `lastDiscrete` records edge-triggered events
         only. Pinch, point and wrist roll resolve against the current selection once selection
         exists (Milestone 10, FR-GST-15). */
      case 'pinch':
      case 'point':
      case 'wristRoll':
        break;
    }
  }

  /** Clears edge history, so a gesture that fired before a tracking loss cannot replay. */
  reset(): void {
    this.#handledAt = -1;
  }
}

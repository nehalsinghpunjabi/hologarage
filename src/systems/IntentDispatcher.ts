import type { Intent } from '../types/intent';
import type { PanelController } from './PanelController';
import type { HologramAnchorSystem } from './HologramAnchorSystem';
import type { EngineController } from './EngineController';
import type { SelectionSystem } from './SelectionSystem';
import type { SpawnSystem } from './SpawnSystem';
import type { WheelController } from './WheelController';

/**
 * Routes intents to the systems that execute them (ARCHITECTURE.md §9.3).
 *
 * This is the far side of the seam. Everything upstream deals in hands and gestures; everything
 * from here on deals in panels, engines and wheels, and neither half knows about the other. A
 * voice or WebXR modality emitting the same intents would arrive here unchanged.
 *
 * Handlers are deliberately tolerant: an intent for a feature the asset does not provide is
 * dropped rather than throwing. With no separate panels, `SET_DOOR_TARGET` simply finds a
 * controller with nothing bound — which is the graceful degradation FR-AST-7 asks for, not an
 * error condition.
 */
export interface IntentTargets {
  readonly spawn: SpawnSystem;
  readonly anchor: Pick<HologramAnchorSystem, 'grabbing'>;
  readonly panels: PanelController;
  readonly engine: EngineController;
  readonly wheels: WheelController;
  readonly selection: SelectionSystem;
}

export function createIntentDispatcher(targets: IntentTargets): (intent: Intent) => void {
  return (intent) => {
    /* A hand closing into a pinch, or opening out of one, passes close to a fist and an open palm.
       While the car is held, moving it is the only thing meant. */
    if (targets.anchor.grabbing) return;

    switch (intent.type) {
      case 'SPAWN_VEHICLE':
        targets.spawn.begin();
        break;

      case 'START_ENGINE':
        /* An engine nobody can see starting would just be running when the car appears. */
        if (targets.spawn.spawned) targets.engine.start();
        break;

      case 'TOGGLE_PANELS':
        if (targets.spawn.complete) targets.panels.toggleAll();
        break;

      case 'DISMISS_VEHICLE':
        if (!targets.spawn.spawned) break;
        targets.spawn.dismiss();
        targets.engine.stop();
        targets.panels.closeAll();
        targets.selection.clear();
        break;

      case 'CLOSE_ALL_DOORS':
        targets.panels.closeAll();
        /* Putting the car back together also puts the interaction state back (FR-SEL-7). */
        targets.selection.clear();
        break;

      case 'SET_DOOR_TARGET':
        targets.panels.setTarget(intent.door, intent.target);
        break;

      case 'SPIN_WHEEL':
        targets.wheels.spin(intent.wheel, intent.angularVelocity);
        break;

      /* Selection and manipulation intents land with Milestone 10's grab handling; the vehicle
         rotation path is driven directly by the manipulation system. */
      case 'SELECT_PART':
      case 'GRAB_BEGIN':
      case 'GRAB_UPDATE':
      case 'GRAB_END':
      case 'ROTATE_VEHICLE':
        break;
    }
  };
}

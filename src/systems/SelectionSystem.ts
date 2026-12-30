import { Raycaster, Vector3, type Mesh } from 'three';
import { GESTURE_TIMING } from '../config/gesture.config';
import { Landmark } from '../config/tracking.config';
import { useAppStore } from '../state/store';
import type { GestureState } from '../types/gesture';
import type { FrameSystem } from '../types/system';
import type { HandFrame } from '../types/tracking';
import type { Milliseconds, Seconds } from '../types/units';
import type { PartId } from '../types/vehicle';
import type { HandProvider } from './HologramAnchorSystem';
import { projectImageToScene, type Stage } from './stageProjection';
import type { VehicleRuntime } from './VehicleRuntime';

/**
 * Pointing, hovering and selection (FR-SEL-1 … FR-SEL-7).
 *
 * ## The ray comes from the finger, not the camera
 *
 * Origin is the index fingertip, direction is PIP → TIP. The user is pointing *in the world*, not
 * moving a cursor, and a camera-through-screen ray would break that illusion the moment the
 * camera drifted (FR-CAM-1).
 *
 * ## Throttled to the input rate
 *
 * Raycasting runs at 30 Hz, matching inference. Casting twice against identical landmark data
 * would double the cost for an identical answer, and hover still lands well inside the 100 ms
 * budget (FR-SEL-5).
 *
 * ## Selection persists
 *
 * Hover follows the finger; selection does not. Point, lower the hand, then pinch — requiring
 * both simultaneously is ergonomically hostile at desk height (FR-SEL-6). Selection clears only
 * on a sustained point at nothing, or on a fist.
 */
const RAYCAST_INTERVAL_MS: Milliseconds = 1000 / 30;

export class SelectionSystem implements FrameSystem {
  readonly id = 'selection' as const;

  readonly #hands: HandProvider;
  readonly #vehicle: VehicleRuntime;
  readonly #stage: Stage;
  readonly #gestures: { readonly state: GestureState };

  readonly #raycaster = new Raycaster();
  readonly #origin = new Vector3();
  readonly #towards = new Vector3();
  readonly #direction = new Vector3();

  #lastCast: Milliseconds = 0;
  #hovered: PartId | null = null;
  #selected: PartId | null = null;
  #hoverSince: Seconds = 0;
  #emptySince: Seconds = 0;

  /* Mirrors of published cold state, so the store is written only on change (ADR-3). */
  #publishedHover: PartId | null = null;
  #publishedSelection: PartId | null = null;

  constructor(
    hands: HandProvider,
    vehicle: VehicleRuntime,
    gestures: { readonly state: GestureState },
    stage: Stage,
  ) {
    this.#stage = stage;
    this.#hands = hands;
    this.#vehicle = vehicle;
    this.#gestures = gestures;
  }

  get hovered(): PartId | null {
    return this.#hovered;
  }

  get selected(): PartId | null {
    return this.#selected;
  }

  /** Clears selection — used by the fist gesture and on tracking loss (FR-SEL-7). */
  clear(): void {
    this.#hovered = null;
    this.#selected = null;
    this.#hoverSince = 0;
    this.#emptySince = 0;
    this.#publish();
  }

  update(delta: Seconds): void {
    const rig = this.#vehicle.rig;
    if (rig === null || rig.interactive.length === 0) return;

    const pointing = this.#gestures.state.active === 'point';
    if (!pointing) {
      /* Hover follows the finger, so it drops immediately; selection is deliberately sticky. */
      if (this.#hovered !== null) {
        this.#hovered = null;
        this.#publish();
      }
      rig.uniforms.uHoveredPart.value = -1;
      return;
    }

    const now = performance.now();
    if (now - this.#lastCast >= RAYCAST_INTERVAL_MS) {
      this.#lastCast = now;
      this.#cast(rig.interactive, rig.uniforms);
    }

    this.#advanceDwell(delta, rig.uniforms);
  }

  #cast(targets: readonly Mesh[], uniforms: { uHoveredPart: { value: number } }): void {
    const hand = this.#pointingHand();
    if (hand === null) {
      this.#hovered = null;
      uniforms.uHoveredPart.value = -1;
      return;
    }

    /* Both points go through the same image-to-scene mapping the hologram uses, so the ray aims
       where the user is actually pointing rather than at a parallel offset. */
    projectImageToScene(
      this.#stage,
      hand.landmarks[Landmark.IndexTip * 3] ?? 0,
      hand.landmarks[Landmark.IndexTip * 3 + 1] ?? 0,
      this.#origin,
    );
    projectImageToScene(
      this.#stage,
      hand.landmarks[Landmark.IndexPip * 3] ?? 0,
      hand.landmarks[Landmark.IndexPip * 3 + 1] ?? 0,
      this.#towards,
    );

    /* PIP → TIP, extended forward: the finger points into the scene, away from the user. */
    this.#direction.subVectors(this.#origin, this.#towards);
    this.#direction.z -= 0.6;
    if (this.#direction.lengthSq() < 1e-8) return;
    this.#direction.normalize();

    this.#raycaster.set(this.#origin, this.#direction);
    const hits = this.#raycaster.intersectObjects(targets as Mesh[], false);

    const hit = hits[0];
    const part = (hit?.object.userData['partId'] as PartId | undefined) ?? null;

    if (part !== this.#hovered) {
      this.#hovered = part;
      this.#hoverSince = 0;
      this.#publish();
    }
    uniforms.uHoveredPart.value =
      part === null ? -1 : ((hit?.object.userData['partIndex'] as number | undefined) ?? -1);
  }

  #advanceDwell(delta: Seconds, uniforms: { uSelectedPart: { value: number } }): void {
    if (this.#hovered !== null) {
      this.#emptySince = 0;
      this.#hoverSince += delta;
      if (
        this.#hoverSince * 1000 >= GESTURE_TIMING.selectDwellMs &&
        this.#selected !== this.#hovered
      ) {
        this.#selected = this.#hovered;
        this.#publish();
        this.#syncSelectionUniform(uniforms);
      }
      return;
    }

    this.#hoverSince = 0;
    this.#emptySince += delta;
    if (this.#emptySince * 1000 >= GESTURE_TIMING.clearDwellMs && this.#selected !== null) {
      this.#selected = null;
      this.#publish();
      this.#syncSelectionUniform(uniforms);
    }
  }

  #syncSelectionUniform(uniforms: { uSelectedPart: { value: number } }): void {
    const rig = this.#vehicle.rig;
    if (rig === null) return;
    const part = this.#selected === null ? undefined : rig.parts.get(this.#selected);
    uniforms.uSelectedPart.value = part?.index ?? -1;
  }

  #pointingHand(): HandFrame | null {
    const hands = this.#hands.hands;
    let best: HandFrame | null = null;
    for (let i = 0; i < hands.length; i++) {
      const hand = hands[i]!;
      if (!hand.present) continue;
      if (best === null || hand.confidence > best.confidence) best = hand;
    }
    return best;
  }

  #publish(): void {
    const store = useAppStore.getState();
    if (this.#hovered !== this.#publishedHover) {
      this.#publishedHover = this.#hovered;
      store.setHovered(this.#hovered);
    }
    if (this.#selected !== this.#publishedSelection) {
      this.#publishedSelection = this.#selected;
      store.setSelected(this.#selected);
    }
  }
}

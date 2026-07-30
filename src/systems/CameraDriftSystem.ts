import { Vector3, type Camera, type Object3D } from 'three';
import { CAMERA_DRIFT, SCENE_CAMERA } from '../config/scene.config';
import type { FrameSystem } from '../types/system';
import type { Seconds } from '../types/units';

const TAU = Math.PI * 2;

/**
 * Slow cinematic drift (FR-CAM-1).
 *
 * The viewpoint moves; the subject stays framed. The rig translates on three mutually prime
 * periods so the path never visibly repeats, and the camera re-aims at its target every frame —
 * producing parallax against a stable subject rather than the whole image sliding, which is what
 * separates a camera move from a pan.
 *
 * The target itself sways very slightly, so framing breathes instead of being locked to a point.
 *
 * Drift is applied to a **parent node**, never to the camera's own transform (ARCHITECTURE.md
 * §6.3): each node has exactly one writing system, and keeping the two separate means nothing
 * later has to contend for the same matrix.
 *
 * No gesture influences any of this. The user rotates the *vehicle*, never the camera, which is
 * what preserves the mental model of holding an object (FR-CAM-3).
 */
export class CameraDriftSystem implements FrameSystem {
  readonly id = 'camera' as const;

  readonly #rig: Object3D;
  readonly #camera: Camera;
  /** Pre-allocated: this runs every frame and must not produce garbage (NFR-PRF-2). */
  readonly #target = new Vector3();
  #phase: Seconds = 0;

  constructor(rig: Object3D, camera: Camera) {
    this.#rig = rig;
    this.#camera = camera;
  }

  update(delta: Seconds): void {
    this.#phase += delta;
    const ms = this.#phase * 1000;

    const { amplitude, periodMs, yawAmplitude, yawPeriodMs } = CAMERA_DRIFT;
    const [baseX, baseY, baseZ] = SCENE_CAMERA.position;
    const [targetX, targetY, targetZ] = SCENE_CAMERA.target;

    this.#rig.position.set(
      baseX + Math.sin((ms / periodMs.x) * TAU) * amplitude.x,
      baseY + Math.sin((ms / periodMs.y) * TAU) * amplitude.y,
      baseZ + Math.cos((ms / periodMs.z) * TAU) * amplitude.z,
    );

    /* Sway the aim point rather than rolling the camera. Roll reads as instability; a drifting
       aim point reads as an operator making small framing adjustments. */
    const sway = Math.sin((ms / yawPeriodMs) * TAU) * yawAmplitude;
    this.#target.set(targetX + sway, targetY + sway * 0.35, targetZ);

    this.#rig.updateMatrixWorld();
    this.#camera.lookAt(this.#target);
  }
}

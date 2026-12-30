import { Vector3, type PerspectiveCamera } from 'three';
import { INTERACTION_PLANE } from '../config/spatial.config';

/**
 * Maps a point in the webcam image to the point in the scene that is drawn on top of it.
 *
 * The feed is shown with `object-fit: cover`, so part of it is cropped and how much depends on the
 * window's shape. The mapping has to undo exactly that crop and then the scene camera's own
 * projection; a fixed image-to-metres scale is right for one window size and drifts off the hand at
 * every other.
 */
export interface Stage {
  /** The scene camera. Null until the canvas mounts. */
  camera: PerspectiveCamera | null;
  /** Width over height of the camera feed as displayed. */
  feedAspect: number;
}

export function createStage(): Stage {
  return { camera: null, feedAspect: 16 / 9 };
}

const origin = new Vector3();
const ray = new Vector3();

export function projectImageToScene(
  stage: Stage,
  imageX: number,
  imageY: number,
  out: Vector3,
): Vector3 {
  const { camera } = stage;
  if (camera === null) return out.set(0, 0, INTERACTION_PLANE.depth);

  const crop = stage.feedAspect / camera.aspect;
  const x = (INTERACTION_PLANE.mirrorX ? 0.5 - imageX : imageX - 0.5) * 2 * Math.max(crop, 1);
  /* Image y grows downward. */
  const y = (0.5 - imageY) * 2 * Math.max(1 / crop, 1);
  return onPlane(camera, x, y, out);
}

/** Moves a scene point so that something `halfWidth` × `halfHeight` metres around it stays in view. */
export function clampToView(
  stage: Stage,
  point: Vector3,
  halfWidth: number,
  halfHeight: number,
): void {
  const { camera } = stage;
  if (camera === null) return;
  camera.getWorldPosition(origin);
  const viewHalfHeight = Math.tan((camera.fov * Math.PI) / 360) * (origin.z - point.z);
  point.x = clampAround(point.x, origin.x, viewHalfHeight * camera.aspect - halfWidth);
  point.y = clampAround(point.y, origin.y, viewHalfHeight - halfHeight);
}

function clampAround(value: number, centre: number, reach: number): number {
  const limit = Math.max(reach, 0);
  return Math.max(centre - limit, Math.min(centre + limit, value));
}

function onPlane(camera: PerspectiveCamera, ndcX: number, ndcY: number, out: Vector3): Vector3 {
  camera.getWorldPosition(origin);
  ray.set(ndcX, ndcY, 0.5).unproject(camera).sub(origin);
  return out.copy(origin).addScaledVector(ray, (INTERACTION_PLANE.depth - origin.z) / ray.z);
}

import { Box3, Group, Vector3, type Object3D } from 'three';
import { VEHICLE_TRANSFORM } from '../config/vehicle.config';

/**
 * Makes any conforming asset land at the same on-screen size (FR-SPC-6, FR-AST-3/4, G-4).
 *
 * The supplied Agera is 0.11 world units long; another model might be 4.3 (metres) or 430
 * (centimetres). Rather than asking every asset to agree on units, the loader measures the
 * bounding box and scales the longest axis to 0.35 m. Orientation correction is applied first,
 * from config, so a Z-up export is handled without editing the file.
 *
 * The model is also recentred laterally and lifted so its lowest point sits at the node origin.
 * That matters for the hologram anchor: FR-SPC-5 places the vehicle 0.175 m *above the palm*, and
 * "above" is only meaningful if the vehicle's own origin is its ground plane rather than its
 * geometric centre — otherwise half the car hangs below the hand.
 */

export interface NormalizationResult {
  /** The node to attach into the scene graph. The source is parented beneath it. */
  readonly root: Group;
  readonly scale: number;
  /** Bounds after normalization, in metres. */
  readonly bounds: Box3;
}

export function normalize(source: Object3D): NormalizationResult {
  const root = new Group();
  root.name = 'VehicleNormalization';

  const { rotation, longestAxis, groundToOrigin } = VEHICLE_TRANSFORM;
  source.rotation.set(rotation.x, rotation.y, rotation.z);
  source.updateMatrixWorld(true);

  const raw = new Box3().setFromObject(source, true);
  const size = raw.getSize(new Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  const scale = longest > 1e-9 ? longestAxis / longest : 1;

  source.scale.setScalar(scale);
  source.updateMatrixWorld(true);

  const scaled = new Box3().setFromObject(source, true);
  const centre = scaled.getCenter(new Vector3());

  /* Centre laterally and longitudinally; sit the model on the origin plane vertically. */
  source.position.x -= centre.x;
  source.position.z -= centre.z;
  source.position.y -= groundToOrigin ? scaled.min.y : centre.y;

  root.add(source);
  root.updateMatrixWorld(true);

  return { root, scale, bounds: new Box3().setFromObject(root, true) };
}

import type { PartId } from '../types/vehicle';
import type { Metres } from '../types/units';

/**
 * The vehicle asset contract (spec §9).
 *
 * HoloGarage loads whatever GLTF satisfies this contract. Nothing in `models/` hard-codes a
 * vehicle: part identity comes from these patterns, so a different car is a config change.
 */

export const VEHICLE_ASSET = {
  /** Served from `public/`, so no bundler involvement and no CDN (FR-ERR-5). */
  url: '/models/agera.glb',
  /** Shown in diagnostics when the load fails. */
  label: 'Koenigsegg Agera RS',
} as const;

/**
 * Name patterns resolved against node names, most specific first.
 *
 * Matching is case-insensitive and each node is claimed at most once, so a broad pattern later in
 * the list cannot steal a node an earlier, narrower pattern already took.
 *
 * The supplied asset is pre-adapted offline by `build/adaptVehicle.mjs`, which creates exactly
 * these group names. The regexes remain deliberately tolerant so a hand-authored model using
 * conventional naming ("Door_L", "wheel_fl") also resolves without code changes.
 */
export const PART_PATTERNS: readonly (readonly [PartId, RegExp])[] = [
  ['wheelFrontLeft', /^(wheel).*(front|fr?)[._-]?(left|l)$|^wheelfrontleft$|wheel[._-]?fl$/i],
  ['wheelFrontRight', /^(wheel).*(front|fr?)[._-]?(right|r)$|^wheelfrontright$|wheel[._-]?fr$/i],
  ['wheelRearLeft', /^(wheel).*(rear|rr?)[._-]?(left|l)$|^wheelrearleft$|wheel[._-]?rl$/i],
  ['wheelRearRight', /^(wheel).*(rear|rr?)[._-]?(right|r)$|^wheelrearright$|wheel[._-]?rr$/i],

  ['caliperFrontLeft', /^caliperfrontleft$|calli?per.*front.*(left|l)$/i],
  ['caliperFrontRight', /^caliperfrontright$|calli?per.*front.*(right|r)$/i],
  ['caliperRearLeft', /^caliperrearleft$|calli?per.*rear.*(left|l)$/i],
  ['caliperRearRight', /^caliperrearright$|calli?per.*rear.*(right|r)$/i],

  ['doorDriver', /^doordriver$|door.*(driver|left|l)$|(driver|left).*door$/i],
  ['doorPassenger', /^doorpassenger$|door.*(passenger|right|r)$|(passenger|right).*door$/i],

  ['steeringWheel', /^steeringwheel$|steering[._-]?wheel/i],
  ['headlights', /^headlights?$|head[._-]?lamp/i],
  ['brakeLights', /^brakelights?$|tail[._-]?(light|lamp)/i],
  ['dashboard', /^dashboard$|dash[._-]?board/i],
  ['exhaust', /^exhaust$|tail[._-]?pipe/i],

  /* `lights` is the combined front+rear group the adapter produces when the source asset does
     not separate them. It resolves to `headlights` so the engine sequence has something to
     drive; the staged front-then-rear ordering needs a split asset (ASSET_VALIDATION.md §5). */
  ['headlights', /^lights$/i],

  /* Broadest last: anything still unclaimed that looks like bodywork. */
  ['body', /^body$|^bodypaint$|body[._-]?lod|chassis/i],
];

/** Parts without which the vehicle is unusable. Everything else degrades (FR-AST-7). */
export const REQUIRED_PARTS: readonly PartId[] = ['body'];

/**
 * Features that switch off when their parts are missing, and the user-facing wording the
 * validator reports. Phrased as asset limitations, because that is what they are.
 */
export const FEATURE_REQUIREMENTS: readonly {
  readonly feature: string;
  readonly parts: readonly PartId[];
  readonly reason: string;
}[] = [
  {
    feature: 'Door interaction',
    parts: ['doorDriver', 'doorPassenger'],
    reason: 'the asset has no separated door geometry',
  },
  {
    feature: 'Steering-wheel animation',
    parts: ['steeringWheel'],
    reason: 'the steering wheel is merged into the interior mesh',
  },
  {
    feature: 'Exhaust glow',
    parts: ['exhaust'],
    reason: 'the exhaust is merged into the body carbon mesh',
  },
  {
    feature: 'Staged brake lights',
    parts: ['brakeLights'],
    reason: 'front and rear lights share one mesh in the asset',
  },
  {
    feature: 'Wheel interaction',
    parts: ['wheelFrontLeft', 'wheelFrontRight', 'wheelRearLeft', 'wheelRearRight'],
    reason: 'the asset does not provide four separable wheels',
  },
];

/** Typed explicitly so booleans widen; a literal `true` makes every read a constant condition. */
export interface VehicleTransformConfig {
  readonly longestAxis: Metres;
  readonly rotation: { readonly x: number; readonly y: number; readonly z: number };
  readonly groundToOrigin: boolean;
  /** Resting orientation as displayed: a three-quarter view, tipped slightly toward the viewer. */
  readonly displayYaw: number;
  readonly displayPitch: number;
}

export const VEHICLE_TRANSFORM: VehicleTransformConfig = {
  /** FR-SPC-6: the longest bounding-box axis is scaled to this, whatever the source units. */
  longestAxis: 0.35,
  /**
   * Correction applied before normalization, for assets that are not glTF-standard
   * (Y-up, -Z forward). The supplied Agera is standard, so this is identity.
   */
  rotation: { x: 0, y: 0, z: 0 },
  /** Lifts the model so its lowest point sits at the anchor origin rather than its centre. */
  groundToOrigin: true,
  displayYaw: -0.65,
  displayPitch: 0.16,
};

/**
 * Raycast proxies (B-5).
 *
 * Selection tests a simplified box per part rather than 175,000 triangles. A car body's visible
 * detail is irrelevant to whether a fingertip is pointing at it, and the difference is the whole
 * raycast sub-budget.
 */
export interface SelectionConfig {
  readonly useProxyGeometry: boolean;
  readonly proxyPadding: number;
}

export const SELECTION_CONFIG: SelectionConfig = {
  useProxyGeometry: true,
  /** Proxy boxes are inflated slightly so grazing rays still register. */
  proxyPadding: 1.04,
};

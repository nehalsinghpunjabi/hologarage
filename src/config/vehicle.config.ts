import type { Vec3Like } from '../types/math';
import type { PanelId, PartId } from '../types/vehicle';
import type { Metres, Milliseconds, Normalized, Radians } from '../types/units';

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

  ['hood', /^hood$|^bonnet$|front[._-]?clam/i],
  ['engineCover', /^enginecover$|engine[._-]?(cover|lid|hood)|rear[._-]?clam/i],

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
    feature: 'Opening panels',
    parts: ['doorDriver', 'doorPassenger', 'hood', 'engineCover'],
    reason: 'the asset has not been through build/splitPanels.mjs',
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

export interface PanelMotion {
  /** How far the panel moves outward, in car lengths, before it is fully clear. */
  readonly slide: Vec3Like;
  /** The fraction of the opening by which the slide is done. */
  readonly slideBy: Normalized;
  /** Turn about the car's left-right axis. Positive tips the front down. */
  readonly turn: Radians;
  readonly stiffness: number;
  /** Wait before moving when everything opens together. */
  readonly delayMs: Milliseconds;
}

const NO_SLIDE = { x: 0, y: 0, z: 0 };

/**
 * How each panel opens, following the real car: the doors move out and then swing upright around their
 * front corner, and the two halves of the body tip away from the cabin.
 */
export const PANEL_MOTION: Readonly<Record<PanelId, PanelMotion>> = {
  doorDriver: {
    slide: { x: 0.07, y: 0.005, z: 0.014 },
    slideBy: 0.35,
    turn: 1.36,
    stiffness: 4.2,
    delayMs: 0,
  },
  doorPassenger: {
    slide: { x: -0.07, y: 0.005, z: 0.014 },
    slideBy: 0.35,
    turn: 1.36,
    stiffness: 4.2,
    delayMs: 0,
  },
  engineCover: { slide: NO_SLIDE, slideBy: 1, turn: -0.8, stiffness: 3.6, delayMs: 250 },
  hood: { slide: NO_SLIDE, slideBy: 1, turn: 0.8, stiffness: 3.6, delayMs: 450 },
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

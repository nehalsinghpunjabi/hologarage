import type { Metres, Milliseconds, Radians } from '../types/units';

/**
 * Environment tuning (FR-CAM-1/4/5, NFR-VIS-*).
 *
 * The garage is dark, blue-dominant and quiet. Warm colour is reserved exclusively for
 * engine-on lighting (NFR-VIS-6), so nothing here may introduce a warm accent — engine state
 * must remain legible at a glance the moment it exists.
 */

/** Named `SCENE_CAMERA` to avoid confusion with `CAMERA_CONFIG` in tracking.config.ts, which
    describes the webcam. */
export const SCENE_CAMERA = {
  fov: 38,
  near: 0.05,
  far: 40,
  /** Level with the hologram and looking straight ahead, as the webcam does. */
  position: [0, 0.95, 1.65] as const,
  /** Used only by the dormant `CameraDriftSystem`. */
  target: [0, 0.95, 0] as const,
} as const;

/**
 * Cinematic drift (FR-CAM-1).
 *
 * Amplitudes are small enough that a still frame reads as composed rather than mid-motion, and
 * the three axes use mutually prime periods so the path never visibly repeats. Drift is applied
 * to a parent node, never to the camera itself, so the camera's own transform stays available
 * for future use without contention.
 */
export const CAMERA_DRIFT = {
  amplitude: { x: 0.115 as Metres, y: 0.055 as Metres, z: 0.07 as Metres },
  periodMs: { x: 19_000 as Milliseconds, y: 13_000 as Milliseconds, z: 23_000 as Milliseconds },
  /** Slow yaw sway, in radians. */
  yawAmplitude: 0.028 as Radians,
  yawPeriodMs: 29_000 as Milliseconds,
} as const;

/**
 * Depth-graded exponential fog (FR-CAM-4, NFR-VIS-2).
 *
 * Density is deliberately low: fog must add depth without flattening the silhouette of whatever
 * sits at the hologram anchor. True raymarched volumetrics were rejected on B-2 grounds — see
 * `scene/README.md`.
 */
export const FOG_CONFIG = {
  color: '#05070c',
  density: 0.085,
} as const;

export const FLOOR_CONFIG = {
  size: 26 as Metres,
  y: 0 as Metres,
  /** Blur in reflection-space pixels. Sharp reflections read as cheap (NFR-VIS-4). */
  blur: [420, 110] as const,
  mixBlur: 1.05,
  mixStrength: 22,
  /** Reflections fade with depth so the floor does not become a mirror at distance. */
  depthScale: 1.1,
  minDepthThreshold: 0.35,
  maxDepthThreshold: 1.35,
  roughness: 0.82,
  metalness: 0.55,
  color: '#080b12',
} as const;

export const GRID_CONFIG = {
  cellSize: 0.25 as Metres,
  cellThickness: 0.5,
  cellColor: '#16304f',
  sectionSize: 1.25 as Metres,
  sectionThickness: 1,
  sectionColor: '#2b6ca8',
  fadeDistance: 17,
  fadeStrength: 1.4,
  /** Sits fractionally above the floor so it is not z-fighting with the reflective plane. */
  y: 0.002 as Metres,
} as const;

/**
 * The studio lighting rig (FR-AST-8).
 *
 * These area lights are rendered once into a cubemap and used as the environment map. That is
 * why there is no `.hdr` asset and no CDN fetch: the rig *is* the environment, and it gives
 * direct authored control over the blue key light that a generic HDRI would not.
 */
export const LIGHTFORMERS = [
  {
    id: 'key',
    form: 'rect',
    intensity: 3.4,
    color: '#7fb4ff',
    position: [-2.4, 2.6, 1.6],
    scale: [3.2, 3.2],
    rotationY: Math.PI / 5,
  },
  {
    id: 'fill',
    form: 'rect',
    intensity: 1.5,
    color: '#3d6ea8',
    position: [2.8, 1.9, 1.1],
    scale: [2.6, 2.6],
    rotationY: -Math.PI / 4.5,
  },
  {
    id: 'rim',
    form: 'rect',
    intensity: 4.2,
    color: '#a9d0ff',
    position: [0, 2.2, -3.1],
    scale: [4.4, 1.5],
    rotationY: Math.PI,
  },
  {
    id: 'overhead',
    form: 'ring',
    intensity: 2.1,
    color: '#5c8fd6',
    position: [0, 4.2, 0],
    scale: [3.4, 3.4],
    rotationX: Math.PI / 2,
  },
  {
    id: 'underglow',
    form: 'circle',
    intensity: 0.9,
    color: '#1e4a7a',
    position: [0, -1.4, 0.4],
    scale: [5, 5],
    rotationX: -Math.PI / 2,
  },
] as const;

export const KEY_LIGHT = {
  color: '#9ec8ff',
  intensity: 2.2,
  position: [-2.6, 3.4, 2.2] as const,
  /** Only this light casts. Shadows are typically the largest single cost in a dark scene. */
  shadowBias: -0.0012,
  shadowNormalBias: 0.02,
  shadowCameraExtent: 4 as Metres,
} as const;

export const AMBIENT_LIGHT = {
  color: '#1b3358',
  intensity: 0.35,
} as const;

/**
 * Ambient motes (FR-CAM-4, NFR-PRF-4).
 *
 * A static `Points` geometry whose motion is computed entirely in the vertex shader from
 * `uTime`. One draw call, and zero CPU cost per frame — a particle system that updates
 * positions on the CPU would fail B-16 and B-14 simultaneously.
 */
export const PARTICLE_CONFIG = {
  /** Half-extents of the volume particles drift within. */
  volume: { x: 7 as Metres, y: 3.6 as Metres, z: 7 as Metres },
  size: 0.016 as Metres,
  color: '#8fc0ff',
  opacity: 0.5,
  /** Vertical drift speed in metres per second. */
  riseSpeed: 0.055,
  /** Horizontal sway amplitude. */
  swayAmplitude: 0.16 as Metres,
  swayPeriodMs: 8600 as Milliseconds,
} as const;

/**
 * Post-processing (ARCHITECTURE.md §12.1, ADR-9).
 *
 * The bloom threshold sits just above 1.0 so only HDR-range emissives bloom, which is what
 * keeps NFR-VIS-1 satisfiable with a single pass. Selective bloom would cost a full extra
 * scene render — more than the entire B-3 budget.
 */
/** The particles the car assembles from. Counts per tier are in `performance.config.ts`. */
export const SPAWN_PARTICLES = {
  /** Mean diameter. */
  size: 0.0032 as Metres,
  color: '#5cc4ff',
  /** Above 1 so they bloom. */
  brightness: 1.8,
} as const;

export const EFFECTS_CONFIG = {
  bloom: {
    luminanceThreshold: 1.0,
    luminanceSmoothing: 0.24,
    intensity: 0.72,
    /** Mip levels come from the quality tier; this is the ceiling. */
    maxLevels: 6,
  },
  depthOfField: {
    focusDistance: 0.0135,
    focalLength: 0.038,
    bokehScale: 2.6,
  },
  vignette: {
    offset: 0.31,
    darkness: 0.72,
  },
} as const;

export const ENVIRONMENT_CONFIG = {
  /** Cubemap resolution for the baked rig. 256 is ample for soft area lighting. */
  resolution: 256,
} as const;

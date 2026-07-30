/**
 * Session lifecycle and platform capability types (NFR-PLT-2/3/4).
 *
 * The capability *types* live here rather than beside the probe implementation because
 * `state/` must reference them and `state/` may not import `utils/`. Keeping the contract in
 * the type layer and the detection in `utils/capabilities.ts` is ordinary dependency inversion.
 */

/**
 * Application boot phases (ARCHITECTURE.md §4.1). The scene mounts at `environment`, before
 * any permission is requested, which is what FR-BOOT-1 requires.
 */
export type LifecyclePhase =
  'probing' | 'unsupported' | 'environment' | 'initializing' | 'ready' | 'shutdown';

/** Every platform feature the application probes for at startup. */
export type CapabilityId =
  | 'secureContext'
  | 'webgl2'
  | 'webassembly'
  | 'wasmSimd'
  | 'getUserMedia'
  | 'webAudio'
  | 'worker'
  | 'offscreenCanvas'
  | 'mediaStreamTrackProcessor';

export interface CapabilityResult {
  readonly id: CapabilityId;
  readonly supported: boolean;
  /** Human-readable name used verbatim in the unsupported-platform panel. */
  readonly label: string;
  /**
   * Required capabilities produce a `fatal` fault when absent. Optional ones select an
   * implementation instead — a missing `mediaStreamTrackProcessor` selects the main-thread
   * tracking source rather than failing (ADR-2).
   */
  readonly required: boolean;
  /** Extra context, such as the detected renderer string. */
  readonly detail?: string;
}

export interface CapabilityReport {
  readonly results: readonly CapabilityResult[];
  /** Required capabilities that are absent. Empty means the platform is supported. */
  readonly missingRequired: readonly CapabilityResult[];
  readonly supported: boolean;
  /** True when WebGL reports a software rasterizer; triggers the reduced quality tier (NFR-PLT-5). */
  readonly softwareRenderer: boolean;
}

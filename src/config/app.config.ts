/**
 * Application-level flags.
 *
 * `__DEV__` and `__PERF_ENABLED__` are compile-time constants replaced by Vite, so guarding a
 * block with one of these lets the minifier remove it entirely from production rather than
 * merely skipping it at runtime.
 *
 * The fields are typed as `boolean` rather than inferred as literal types. That is deliberate:
 * these are switches a developer flips locally, and literal types would both make every flip a
 * type change and cause the linter to flag reading them as a constant condition.
 */
export interface AppConfig {
  readonly name: string;
  /** Landmark overlay and other tracking diagnostics (T-6.12). */
  readonly showTrackingDebug: boolean;
  /**
   * The dimmed webcam inset (FR-TRK-6). Default off in every build: the fiction is a hologram
   * in a garage, not a webcam filter.
   */
  readonly showCameraInset: boolean;
  /** Leva tuning panel, introduced in Milestone 7. Excluded from production builds (B-18). */
  readonly showTuningPanel: boolean;
  /** Surfaces live budget readouts in the diagnostics panel (T-14.10). */
  readonly showBudgetReadouts: boolean;
  /**
   * The single toggle for the developer overlay.
   *
   * Only consulted in development builds: the call site in `App.tsx` gates on `__DEV__` *first*,
   * so production never evaluates it. Set to `false` to work without the overlay while keeping
   * the dev server running.
   */
  readonly showDevOverlay: boolean;
}

export const APP_CONFIG: AppConfig = {
  name: 'HoloGarage',
  showTrackingDebug: __DEV__,
  showCameraInset: false,
  showTuningPanel: __DEV__,
  showBudgetReadouts: __PERF_ENABLED__,
  showDevOverlay: true,
};

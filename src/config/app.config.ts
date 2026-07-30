/**
 * Application-level flags.
 *
 * `__DEV__` and `__PERF_ENABLED__` are compile-time constants replaced by Vite, so guarding a
 * block with one of these lets the minifier remove it entirely from production rather than
 * merely skipping it at runtime.
 */
export const APP_CONFIG = {
  name: 'HoloGarage',

  /** Landmark overlay and other tracking diagnostics (T-6.12). Off in production. */
  showTrackingDebug: __DEV__,

  /**
   * The dimmed webcam inset (FR-TRK-6). Default off in every build: the fiction is a hologram
   * in a garage, not a webcam filter.
   */
  showCameraInset: false,

  /** Leva tuning panel. Excluded from production builds entirely (B-18). */
  showTuningPanel: __DEV__,

  /** Surfaces live budget readouts in the diagnostics panel (T-14.10). */
  showBudgetReadouts: __PERF_ENABLED__,
} as const;

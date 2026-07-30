/// <reference types="vite/client" />

/**
 * Compile-time flags injected by Vite's `define` (see vite.config.ts).
 *
 * Declaring them as constants rather than reading `import.meta.env` at each site is what lets
 * the minifier fold `if (__PERF_ENABLED__)` to nothing in production, which is how the perf
 * probe reaches literally zero cost when compiled out.
 */
declare const __PERF_ENABLED__: boolean;
declare const __DEV__: boolean;

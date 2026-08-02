import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Benchmark configuration, separate from the test run on purpose.
 *
 * Timing assertions under CI contention are flaky, and a flaky gate is an ignored gate. The
 * deterministic half of the same guarantee — that the input pipeline does not allocate — lives
 * in the ordinary suite as pool-identity and counter assertions, which cannot drift with machine
 * load. These benchmarks report numbers for the milestone record and for spotting regressions
 * between milestones.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  define: {
    __PERF_ENABLED__: 'true',
    __DEV__: 'false',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.bench.ts'],
    benchmark: {
      include: ['src/**/*.bench.ts'],
      reporters: ['default'],
    },
  },
});

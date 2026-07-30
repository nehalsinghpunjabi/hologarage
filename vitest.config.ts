import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Tests run in the Node environment. Everything under test in this project is deliberately
 * pure — filters, pools, registries, percentile maths — so a DOM shim would add a dependency
 * and a startup cost to verify nothing.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  define: {
    __PERF_ENABLED__: 'true',
    __DEV__: 'true',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    reporters: 'dot',
  },
});

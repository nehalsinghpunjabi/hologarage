import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import { visualizer } from 'rollup-plugin-visualizer';
import { bundleBudget } from './build/bundleBudget';

/**
 * `analyze` mode produces a production build with instrumentation left in and a treemap report.
 * It exists so the Milestone 15 gate can measure a realistic build rather than a dev build,
 * which is several times slower and would make every timing budget meaningless.
 */
export default defineConfig(({ mode }) => {
  const isAnalyze = mode === 'analyze';
  const instrumented = mode !== 'production';

  const plugins: PluginOption[] = [react(), bundleBudget({ verbose: isAnalyze })];

  if (isAnalyze) {
    /* `rollup-plugin-visualizer` is typed against its own Rollup version, which does not
       structurally match Vite's re-export. The cast is confined to this one boundary rather
       than loosening the rule for the whole file. */
    plugins.push(
      visualizer({
        filename: 'stats.html',
        gzipSize: true,
        brotliSize: true,
        template: 'treemap',
      }) as PluginOption,
    );
  }

  return {
    plugins,

    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },

    define: {
      /* Compile-time flags. Guarding a call site with `if (PERF_ENABLED)` lets the minifier
         remove instrumentation entirely from production, satisfying T-4.9's "0 when compiled
         out" requirement — a runtime boolean could not. */
      __PERF_ENABLED__: JSON.stringify(instrumented),
      __DEV__: JSON.stringify(mode === 'development'),
    },

    build: {
      /* NFR-PLT-1 targets Chromium >= 120, so downlevelling below ES2022 would only add
         transpilation weight for browsers we do not support. */
      target: 'es2022',
      sourcemap: isAnalyze,
      reportCompressedSize: false,
    },

    server: {
      /* getUserMedia requires a secure context (NFR-PLT-3). localhost qualifies. */
      host: 'localhost',
      port: 5173,
    },
  };
});

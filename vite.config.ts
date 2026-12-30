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

    optimizeDeps: {
      /**
       * MediaPipe must not be pre-bundled.
       *
       * `HandLandmarker` loads its WebAssembly runtime with a *runtime* `import()` of
       * `<wasmPath>/vision_wasm_internal.js`, where `wasmPath` is the string given to
       * `FilesetResolver.forVisionTasks()` — for us, `/mediapipe/wasm` under `public/`.
       *
       * Vite's dependency optimizer runs the package through esbuild, and the resulting
       * pre-bundle makes that import visible to the dev server's import analysis. The server
       * then requests the URL with its `?import` marker, and Vite refuses: files in `public/`
       * are copied verbatim and are deliberately outside the module graph, so they cannot be
       * imported as modules. The result is
       * `Failed to load url /mediapipe/wasm/vision_wasm_internal.js`.
       *
       * Excluding the package leaves the dynamic import untouched, so the browser fetches the
       * URL as a plain script exactly as MediaPipe intends. The production build was never
       * affected — Rollup leaves a fully dynamic specifier alone — which is why this failed in
       * `dev` while `build` succeeded.
       */
      exclude: ['@mediapipe/tasks-vision'],
    },

    worker: {
      /**
       * The tracking worker must be **classic**, because MediaPipe bootstraps its wasm runtime
       * through `importScripts` when no `document` is present — a module worker has neither, and
       * fails with "ModuleFactory not set" no matter how the bundle is routed in. `importScripts`
       * is also the one loader form Vite never rewrites, so MediaPipe's fetch of its wasm glue
       * out of `public/` reaches the network untouched. See `tracking.worker.ts`.
       *
       * `iife` is already the build default; it is pinned here so the guarantee is explicit and
       * survives a Vite upgrade that changes the default, and so dev and build cannot diverge —
       * that divergence is what hid the original MediaPipe failure.
       *
       * `iife` cannot code-split, which costs nothing: the worker is one entry whose only heavy
       * dependency is fetched at run time rather than imported.
       */
      format: 'iife',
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

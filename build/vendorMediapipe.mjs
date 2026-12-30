/**
 * Copies the MediaPipe runtime out of `node_modules` into `public/mediapipe/`.
 *
 * OD-2 requires every MediaPipe asset to be served locally — the app must make no runtime CDN
 * request. That means the wasm runtime, the hand-landmark model and the JS bundle all live under
 * `public/`, which puts them outside the module graph and therefore outside npm's reach: a
 * dependency bump updates `node_modules` and leaves the vendored copies stale. This script is how
 * they are re-synced, and `postinstall` runs it so a fresh clone is correct without a manual step.
 *
 * The **IIFE** bundle is the one vendored, not the ESM build: the tracking worker is a classic
 * worker and loads it with `importScripts`, which is the only loader form Vite never rewrites.
 * See `src/perception/tracking.worker.ts` for the full reasoning.
 *
 * The model file is not part of the npm package and is not touched here.
 */
import { constants, copyFile, mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const from = join(root, 'node_modules', '@mediapipe', 'tasks-vision');
const to = join(root, 'public', 'mediapipe');

/** Loader glue plus binaries, for all three wasm variants MediaPipe may select at run time. */
const WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_nosimd_internal.js',
  'vision_wasm_nosimd_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];

async function main() {
  try {
    await stat(from);
  } catch {
    console.error(`[vendor:mediapipe] ${from} not found — run npm install first.`);
    process.exitCode = 1;
    return;
  }

  await mkdir(join(to, 'wasm'), { recursive: true });

  const copies = [
    [join(from, 'vision_bundle.js'), join(to, 'vision_bundle.js')],
    ...WASM_FILES.map((name) => [join(from, 'wasm', name), join(to, 'wasm', name)]),
  ];

  for (const [source, destination] of copies) {
    await copyFile(source, destination, constants.COPYFILE_FICLONE);
  }

  console.log(`[vendor:mediapipe] ${String(copies.length)} files copied to public/mediapipe/.`);
}

await main();

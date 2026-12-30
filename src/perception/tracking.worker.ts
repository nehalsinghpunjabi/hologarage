/* The worker's DOM lib lacks the runtime-only MediaStreamTrackProcessor declaration. */
/* eslint-disable @typescript-eslint/no-unnecessary-condition */
/* `consistent-type-imports` prefers `import type` statements, and everywhere else in this project
   that is right. Here it is actively wrong: an `import` *statement* makes the file a module, and
   esbuild then emits `export {};`, which the browser rejects when loading a classic worker
   ("Unexpected token 'export'"). Inline `import(...)` type annotations are erased and leave the
   file a script, which is the only form that loads. Disabled for this file alone. */
/* eslint-disable @typescript-eslint/consistent-type-imports */
/**
 * MediaPipe is imported **dynamically, at run time** — deliberately, and it must stay that way.
 *
 * A static import puts the package in the worker's module graph, and Vite bundles a worker entry
 * in dev rather than serving it as loose modules. That bundling inlines MediaPipe and rewrites the
 * runtime `import()` it uses to fetch `<wasmPath>/vision_wasm_internal.js`, appending Vite's
 * `?import` marker. The file lives in `public/`, which is deliberately outside the module graph,
 * so the dev server answers 500 and the worker dies with
 * "Failed to fetch dynamically imported module".
 *
 * `optimizeDeps.exclude` does not help here: it governs dependency pre-bundling for the *main*
 * graph, not the worker's. A dynamic import keeps the package out of the bundled entry, so its
 * internal wasm fetch is never analyzed — which is exactly why the main-thread source, which has
 * always imported it dynamically, works. Type-only imports are erased and do not re-create the
 * static edge.
 */
/* Types are referenced with inline `import(...)` type syntax rather than `import type` statements.
   Both are erased, but an `import`/`export` *statement* makes the file a module, and esbuild then
   emits a bare `export {};` — enough for the browser to reject it as a classic worker with
   "Unexpected token 'export'". Inline import types leave the file a script. */
type HandLandmarker = import('@mediapipe/tasks-vision').HandLandmarker;
type HandLandmarkerResult = import('@mediapipe/tasks-vision').HandLandmarkerResult;
type WorkerInitConfig = import('./contracts').WorkerInitConfig;
/**
 * MediaPipe is loaded with `importScripts` from the vendored IIFE bundle, and this worker is a
 * **classic** worker so that it can be. Both are forced by the library, not by preference.
 *
 * MediaPipe bootstraps its wasm runtime like this (minified, from `vision_bundle`):
 *
 * ```js
 * if ("function" != typeof importScripts) { document.createElement("script") … }
 * else importScripts(loaderPath);
 * if (!self.ModuleFactory) throw Error("ModuleFactory not set.");
 * ```
 *
 * It needs a `document` or `importScripts`. A **module worker has neither**, which is a dead end
 * rather than a configuration problem: routing the ESM bundle in by URL gets as far as
 * "ModuleFactory not set", because the glue script can never be injected. `importScripts` is
 * also, conveniently, the one loader form Vite never analyzes.
 *
 * That matters because the package cannot be imported by specifier here at all. Any ES import,
 * static or dynamic, puts it in the worker's module graph, and Vite *bundles* a worker entry
 * rather than serving it as loose modules. Bundling rewrites MediaPipe's runtime fetch of
 * `<wasmPath>/vision_wasm_internal.js` with Vite's `?import` marker; `public/` is deliberately
 * outside the module graph, so the dev server answers 500 and the worker dies with "Failed to
 * fetch dynamically imported module". `optimizeDeps.exclude` cannot reach this — it governs the
 * *main* graph's pre-bundling, which is exactly why that fix repaired `MainThreadTrackingSource`
 * and left this file broken. The escapes fail too: a literal `/public` specifier is rejected by
 * the worker bundler outright, and a variable one is wrapped in `__vite__injectQuery(spec,
 * 'import')`, which re-appends `?import` at run time. `@vite-ignore` suppresses resolution, not
 * that wrapper.
 *
 * ## Why this file has no `import` statements
 *
 * Being classic is not free under Vite. In dev, `?worker` emits a wrapper that hardcodes
 * `type: "module"` whatever `worker.format` says, and a plain `new Worker(new URL(…))` is served
 * as an ES module — so a worker with ES imports cannot be classic in development, and dies on
 * "Cannot use import statement outside a module". Only a file that emits **no import statements**
 * parses under both. So this worker takes its configuration over the `init` message instead of
 * importing `tracking.config`, which keeps one source of truth without a module edge. Type-only
 * imports are erased and are safe.
 *
 * (`typeof importScripts === 'function'` is true in module workers too — it exists and throws on
 * call — so it cannot be used to detect the context. The guard below reports the call's failure
 * rather than predicting it.)
 *
 * `MainThreadTrackingSource` keeps its package import: it runs where `document` exists and is not
 * bundled, so it never had either problem, and routing both through one loader would buy nothing
 * but coupling.
 *
 * The bundle is vendored under `public/mediapipe/` beside the wasm runtime and the model, per
 * OD-2 (no runtime CDN downloads); `npm run vendor:mediapipe` re-copies it after a bump.
 */
const MEDIAPIPE_BUNDLE_URL = '/mediapipe/vision_bundle.js';

/** The IIFE bundle assigns its namespace to `self.Vision`. */
type VisionNamespace = typeof import('@mediapipe/tasks-vision');

const scope = self;
const post = (message: unknown, transfer?: Transferable[]): void => {
  (self as unknown as { postMessage(value: unknown, items?: Transferable[]): void }).postMessage(
    message,
    transfer,
  );
};
/**
 * Loads the vendored bundle once and hands back its namespace.
 *
 * `importScripts` is synchronous and idempotent per URL, but the global is read back explicitly
 * rather than assumed: were the file ever missing or replaced, `Vision` would be `undefined` and
 * every later call would fail as an opaque "cannot read property of undefined" rather than
 * naming its cause.
 */
function loadVision(): VisionNamespace {
  const global = scope as unknown as {
    importScripts: (...urls: string[]) => void;
    Vision?: VisionNamespace;
  };

  if (global.Vision === undefined) {
    try {
      global.importScripts(MEDIAPIPE_BUNDLE_URL);
    } catch (cause) {
      /* In a module worker this throws "Module scripts don't support importScripts()". MediaPipe
         cannot bootstrap there at all, so name the cause: it is a build-configuration fault, not
         a missing asset, and the two would otherwise be indistinguishable in the fallback log. */
      throw new Error(
        `Could not load ${MEDIAPIPE_BUNDLE_URL}. ` +
          'The tracking worker must be a classic worker; check `worker.format` in vite.config.ts.',
        { cause },
      );
    }
  }

  const vision = global.Vision;
  if (vision === undefined) {
    throw new Error(`${MEDIAPIPE_BUNDLE_URL} loaded but did not define the Vision global.`);
  }
  return vision;
}

/**
 * Flattens an error and its `cause` chain into one line.
 *
 * Errors do not structured-clone usefully, so the reason has to cross the worker boundary as
 * text — and the cause is usually the informative half ("Module scripts don't support
 * importScripts()" under a message about worker format).
 */
function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const head = `${error.name}: ${error.message}`;
  return error.cause === undefined ? head : `${head} (caused by ${describe(error.cause)})`;
}

let landmarkCount = 0;
let maxHands = 0;
let components = 0;
let landmarker: HandLandmarker | null = null;
let paused = false;
let reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
/**
 * Buffers returned by the main thread, ready to be filled again.
 *
 * Every sample transfers its two `ArrayBuffer`s out, which detaches them here; without a way back
 * the worker would allocate two `Float32Array`s per frame forever. The main thread already sent a
 * `recycle` message after copying out of them — the worker simply never handled it, so the
 * protocol existed on one side only and the allocation happened anyway. This is the other half.
 */
const free: ArrayBuffer[] = [];

/**
 * A strictly increasing timestamp for `detectForVideo`.
 *
 * MediaPipe rejects a frame whose timestamp is not greater than the last, and `performance.now()`
 * can repeat within a millisecond on a fast stream. Advancing by a microsecond on collision keeps
 * the value honest as a clock while guaranteeing monotonicity.
 */
let lastTimestamp = -1;
function nextTimestamp(now: number): number {
  lastTimestamp = now > lastTimestamp ? now : lastTimestamp + 0.001;
  return lastTimestamp;
}

/**
 * A zeroed view over a recycled buffer, or a fresh one when the pool is empty.
 *
 * Recycled memory carries the previous frame's landmarks. Only offsets below `handCount` are ever
 * read, so stale values past that are unreachable — but zeroing costs ~126 floats and removes the
 * need for every future reader to know that rule.
 */
function take(length: number): Float32Array {
  const bytes = length * Float32Array.BYTES_PER_ELEMENT;
  while (free.length > 0) {
    const buffer = free.pop()!;
    /* A resolution change alters the sample size; buffers from before it are simply dropped. */
    if (buffer.byteLength === bytes) {
      const view = new Float32Array(buffer);
      view.fill(0);
      return view;
    }
  }
  return new Float32Array(length);
}

scope.onmessage = async (
  event: MessageEvent<{
    type: string;
    readable?: ReadableStream<VideoFrame>;
    landmarks?: ArrayBuffer;
    world?: ArrayBuffer;
    config?: WorkerInitConfig;
  }>,
) => {
  try {
    if (event.data.type === 'init') {
      const config = event.data.config;
      if (config === undefined) throw new Error('init message carried no config.');
      landmarkCount = config.landmarkCount;
      maxHands = config.maxHands;
      components = landmarkCount * 3;

      const vision = loadVision();
      const files = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm');
      landmarker = await vision.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/mediapipe/hand_landmarker.task', delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: maxHands,
      });
      post({ type: 'ready' });
    } else if (event.data.type === 'bind') {
      /* The frame stream is built on the main thread and transferred in, because a
         `MediaStreamTrack` is not transferable and never reaches this side. See
         `WorkerTrackingSource.bind`. */
      const readable = event.data.readable;
      if (readable === undefined) throw new Error('bind message carried no readable stream.');
      reader = readable.getReader();
      void loop();
    } else if (event.data.type === 'recycle') {
      /* Buffers handed back after the main thread copied out of them, so steady-state inference
         allocates nothing. Both are returned together or not at all. */
      const { landmarks, world } = event.data;
      if (landmarks !== undefined && world !== undefined) {
        free.push(landmarks, world);
      }
    } else if (event.data.type === 'suspend') paused = true;
    else if (event.data.type === 'resume') paused = false;
  } catch (error) {
    /* The reason must cross the worker boundary. A bare `{type:'error'}` made a worker failure
       indistinguishable from any other, so the source fell back to the main thread silently and
       the actual cause — a MediaPipe load fault, a missing asset, a GPU delegate refusal — was
       unrecoverable from outside. Errors do not structured-clone usefully, so send the text. */
    post({ type: 'error', phase: event.data.type, reason: describe(error) });
  }
};
/**
 * Reads frames forever, reporting rather than dying quietly.
 *
 * The caller starts this with `void loop()`, so before this wrapper existed a throw anywhere in
 * the read/infer/post path became an unhandled rejection inside the worker: the stream stopped,
 * no sample ever arrived, and the main thread saw a source that had initialized successfully and
 * then simply went silent — the hardest possible failure to attribute. Every exit now says why.
 */
async function loop(): Promise<void> {
  try {
    await pump();
    post({ type: 'error', phase: 'loop', reason: 'Frame stream ended.' });
  } catch (error) {
    post({ type: 'error', phase: 'loop', reason: describe(error) });
  }
}

async function pump(): Promise<void> {
  while (reader !== null) {
    const next = await reader.read();
    if (next.done || next.value === undefined) return;
    const frame = next.value;
    /**
     * `close()` must run even if inference throws.
     *
     * A `VideoFrame` holds a decoder buffer that garbage collection does not release on any
     * useful timescale — Chromium warns "a VideoFrame was garbage collected without being
     * closed", and a stalled decoder pipeline follows. Closing at the end of the loop body left
     * one frame leaked per failure, and since a failure here also ends the stream, that was the
     * frame most likely to matter.
     */
    try {
      processFrame(frame);
    } finally {
      frame.close();
    }
  }
}

function processFrame(frame: VideoFrame): void {
  if (!paused && landmarker !== null) {
    {
      const started = performance.now();
      /* MediaPipe requires a strictly increasing timestamp; two frames landing in the same
         millisecond would otherwise be rejected outright. */
      const timestamp = nextTimestamp(started);
      const result = landmarker.detectForVideo(frame, timestamp);
      const landmarks = take(maxHands * components);
      const world = take(maxHands * components);
      const hands: ('left' | 'right')[] = [];
      const confidence: number[] = [];
      pack(result, landmarks, world, hands, confidence);
      post(
        {
          type: 'sample',
          /* A worker's `performance.now()` counts from the worker's own creation, so it is sent as
             wall-clock time and converted back by `WorkerTrackingSource`. */
          timestamp: performance.timeOrigin + started,
          inferenceMs: performance.now() - started,
          handCount: hands.length,
          landmarks: landmarks.buffer,
          world: world.buffer,
          hands,
          confidence,
        },
        [landmarks.buffer, world.buffer],
      );
    }
  }
}
function pack(
  result: HandLandmarkerResult,
  landmarks: Float32Array,
  world: Float32Array,
  hands: ('left' | 'right')[],
  confidence: number[],
): void {
  for (let h = 0; h < Math.min(result.landmarks.length, maxHands); h++) {
    const category = result.handedness[h]?.[0];
    hands.push(category?.categoryName === 'Left' ? 'left' : 'right');
    confidence.push(category?.score ?? 0);
    for (let i = 0; i < landmarkCount; i++) {
      const p = result.landmarks[h]?.[i];
      const w = result.worldLandmarks[h]?.[i];
      const base = h * components + i * 3;
      if (p !== undefined) {
        landmarks[base] = p.x;
        landmarks[base + 1] = p.y;
        landmarks[base + 2] = p.z;
      }
      if (w !== undefined) {
        world[base] = w.x;
        world[base + 1] = w.y;
        world[base + 2] = w.z;
      }
    }
  }
}

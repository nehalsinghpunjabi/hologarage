/// <reference types="vite/client" />

/**
 * Compile-time flags injected by Vite's `define` (see vite.config.ts).
 *
 * Declaring them as constants rather than reading `import.meta.env` at each site is what lets
 * the minifier fold `if (__PERF_ENABLED__)` to nothing in production, which is how per-stage
 * instrumentation costs nothing there. Nothing the app relies on may sit behind it.
 */
declare const __PERF_ENABLED__: boolean;
declare const __DEV__: boolean;

/**
 * `MediaStreamTrackProcessor` (Insertable Streams for MediaStreamTrack).
 *
 * Shipping in Chromium since 94 but absent from TypeScript's DOM lib, so it has to be declared.
 * It is declared here rather than cast at the call site because presence is a genuine capability
 * gate — `WorkerTrackingSource` refuses worker inference without it — and a local `as` cast would
 * hide that behind an assertion.
 *
 * It exposes the track's frames as a `ReadableStream<VideoFrame>`, which *is* transferable. That
 * is the whole reason the worker path works: the track itself can be neither cloned nor
 * transferred, so the processor is built on the main thread and only its `readable` is handed to
 * the worker.
 */
declare class MediaStreamTrackProcessor<T = VideoFrame> {
  constructor(init: { track: MediaStreamTrack; maxBufferSize?: number });
  readonly readable: ReadableStream<T>;
}

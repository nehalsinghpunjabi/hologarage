import type { CapabilityId, CapabilityReport, CapabilityResult } from '../types/session';

/**
 * Platform capability detection (T-4.11, NFR-PLT-2/3/4/5).
 *
 * This runs before anything else, because every later stage assumes its results and a clear
 * "your browser lacks WebGL2" beats a cascade of downstream failures. Required capabilities
 * produce the application's only `fatal` fault; optional ones select an implementation instead —
 * a missing `MediaStreamTrackProcessor` picks the main-thread tracking source rather than
 * failing the app (ADR-2).
 */

/**
 * A minimal WebAssembly module that uses a SIMD opcode. `WebAssembly.validate` rejects it on
 * engines without SIMD support; there is no feature flag to query, so this is the standard
 * detection technique.
 *
 * The module is a single function `() -> v128` whose body is `i32.const 0; i8x16.splat; end` —
 * `i8x16.splat` (`0xfd 0x0f`) consumes the i32 and leaves a `v128` on the stack, matching the
 * declared result type.
 *
 * The body must leave that value in place. An earlier version of this probe included a `drop`
 * (`0x1a`) before `end`, which emptied the stack against a declared `v128` return and made the
 * module **invalid on every engine** — so the probe reported "no SIMD" universally and the
 * capability gate blocked the application on hardware that supported it perfectly well. Verified
 * against a non-SIMD control module of the same shape, which validates true.
 *
 *   magic + version      00 61 73 6d 01 00 00 00
 *   type section         01 05 01 60 00 01 7b      1 type: () -> v128
 *   function section     03 02 01 00               1 function, type 0
 *   code section         0a 08 01 06 00 41 00 fd 0f 0b
 */
const WASM_SIMD_PROBE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b, 0x03,
  0x02, 0x01, 0x00, 0x0a, 0x08, 0x01, 0x06, 0x00, 0x41, 0x00, 0xfd, 0x0f, 0x0b,
]);

const SOFTWARE_RENDERER_PATTERN = /swiftshader|llvmpipe|software|basic render/i;

interface WebGLProbeResult {
  supported: boolean;
  softwareRenderer: boolean;
  detail?: string;
}

/**
 * Probes WebGL2 and releases the context immediately.
 *
 * Contexts are a scarce browser resource — leaving probe contexts alive can starve the real
 * renderer later, so this explicitly forces loss rather than relying on collection.
 */
function probeWebGL2(): WebGLProbeResult {
  let canvas: HTMLCanvasElement | null = null;
  let gl: WebGL2RenderingContext | null = null;
  try {
    canvas = document.createElement('canvas');
    gl = canvas.getContext('webgl2');
    if (gl === null) return { supported: false, softwareRenderer: false };

    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info') as {
      UNMASKED_RENDERER_WEBGL: number;
    } | null;

    if (debugInfo === null) {
      /* Many browsers now restrict this extension for fingerprinting reasons. Absence is not a
         failure — it only means we cannot detect a software rasterizer and must assume hardware. */
      return { supported: true, softwareRenderer: false };
    }

    const renderer: unknown = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
    if (typeof renderer !== 'string') return { supported: true, softwareRenderer: false };

    return {
      supported: true,
      softwareRenderer: SOFTWARE_RENDERER_PATTERN.test(renderer),
      detail: renderer,
    };
  } catch (error) {
    return {
      supported: false,
      softwareRenderer: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  } finally {
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    canvas?.remove();
  }
}

function probeWasmSimd(): boolean {
  try {
    return WebAssembly.validate(WASM_SIMD_PROBE);
  } catch {
    return false;
  }
}

function probeGetUserMedia(): boolean {
  /* Typed as always-present in lib.dom, but genuinely absent on non-secure origins and in some
     embedded webviews, so the check is real despite what the types claim. */
  const nav: Partial<Navigator> = navigator;
  return typeof nav.mediaDevices?.getUserMedia === 'function';
}

function result(
  id: CapabilityId,
  label: string,
  required: boolean,
  supported: boolean,
  detail?: string,
): CapabilityResult {
  return detail === undefined
    ? { id, label, required, supported }
    : { id, label, required, supported, detail };
}

export function probeCapabilities(): CapabilityReport {
  const webgl = probeWebGL2();

  const results: CapabilityResult[] = [
    result(
      'secureContext',
      'Secure context (HTTPS or localhost)',
      true,
      isSecureContext,
      isSecureContext ? undefined : 'Camera access requires https:// or http://localhost.',
    ),
    result('webgl2', 'WebGL 2', true, webgl.supported, webgl.detail),
    result('webassembly', 'WebAssembly', true, typeof WebAssembly === 'object'),
    result('wasmSimd', 'WebAssembly SIMD', true, probeWasmSimd()),
    result('getUserMedia', 'Camera access API', true, probeGetUserMedia()),
    /* Required as an API, per NFR-PLT-2. Audio *blocked* by autoplay policy is a separate,
       recoverable condition raised as the AUDIO_BLOCKED warning, not a platform failure. */
    result('webAudio', 'Web Audio', true, 'AudioContext' in globalThis),
    /* Optional: their absence selects the main-thread tracking source (ADR-2). */
    result('worker', 'Web Workers', false, 'Worker' in globalThis),
    result('offscreenCanvas', 'OffscreenCanvas', false, 'OffscreenCanvas' in globalThis),
    result(
      'mediaStreamTrackProcessor',
      'MediaStreamTrackProcessor',
      false,
      'MediaStreamTrackProcessor' in globalThis,
    ),
  ];

  const missingRequired = results.filter((entry) => entry.required && !entry.supported);

  return {
    results,
    missingRequired,
    supported: missingRequired.length === 0,
    softwareRenderer: webgl.softwareRenderer,
  };
}

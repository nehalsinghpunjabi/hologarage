import type { MeshStandardMaterial, Object3D } from 'three';
import { forEachMesh, materialsOf } from './materialUtils';
import type { HologramUniforms } from './VehicleRig';

/**
 * The shader object Three.js hands to `onBeforeCompile`.
 *
 * Derived from the callback signature rather than imported: Three.js renamed this type between
 * versions, and deriving it means a version bump cannot silently break the import.
 */
type HologramShader = Parameters<NonNullable<MeshStandardMaterial['onBeforeCompile']>>[0];

/**
 * Turns the vehicle's PBR materials into hologram materials (ADR-10, NFR-VIS-3).
 *
 * ## Patching, not replacing
 *
 * `onBeforeCompile` injects into the standard shader rather than replacing it with a custom
 * `ShaderMaterial`. Everything the spec asks for — a fresnel rim, scanlines, a dissolve threshold
 * — is *additive* over a normal lit result. A custom material would mean reimplementing
 * image-based lighting, fog, tone mapping and shadow reception from scratch, and re-breaking on
 * every Three.js upgrade, to reach a worse place.
 *
 * All injection is centralized here, so a Three.js version bump has exactly one point of impact.
 *
 * ## Dissolve by discard, not by alpha
 *
 * Materialization could be done with transparency, but transparent materials need sorting, they
 * break depth writes, and they multiply overdraw across 660 meshes. A hard `discard` against a
 * sweeping threshold gives the same read — geometry resolving from the ground up — while every
 * surface stays opaque and depth-correct. The bright band at the dissolve edge is what sells it.
 *
 * ## Per-part highlighting
 *
 * Materials are shared across parts, so a material uniform cannot say "this part is hovered".
 * The highlight uniform is written in each mesh's `onBeforeRender`, which Three.js calls
 * immediately before that object's draw call — so the value is correct per draw even though the
 * material is shared.
 */

const VERTEX_HEADER = /* glsl */ `
  varying vec3 vHoloWorldPos;
  varying vec3 vHoloNormalW;
  varying float vHoloHeight;
`;

const VERTEX_BODY = /* glsl */ `
  vec4 hgWorld = modelMatrix * vec4(transformed, 1.0);
  vHoloWorldPos = hgWorld.xyz;
  vHoloNormalW = normalize(mat3(modelMatrix) * objectNormal);
  vHoloHeight = (position.y - uDissolveMinY) / max(uDissolveHeight, 1e-5);
`;

const FRAGMENT_HEADER = /* glsl */ `
  uniform float uMaterialize;
  uniform float uEngineIntensity;
  uniform float uTime;
  uniform float uFresnelPower;
  uniform float uScanlineDensity;
  uniform vec3  uHoloColor;
  uniform float uDissolveMinY;
  uniform float uDissolveHeight;
  uniform float uHighlight;
  uniform float uEmissiveBoost;

  varying vec3 vHoloWorldPos;
  varying vec3 vHoloNormalW;
  varying float vHoloHeight;
`;

const FRAGMENT_BODY = /* glsl */ `
  {
    // The sweep resolves the vehicle from the ground up; a small band above it is the leading
    // edge, which is what makes the dissolve read as construction rather than as a fade.
    float sweep = uMaterialize * 1.25 - 0.15;
    float edge = sweep - vHoloHeight;

    if (edge < 0.0) discard;

    vec3 viewDir = normalize(cameraPosition - vHoloWorldPos);
    float facing = clamp(dot(viewDir, normalize(vHoloNormalW)), 0.0, 1.0);
    float fresnel = pow(1.0 - facing, uFresnelPower);

    // Scanlines run through world space so they stay put on the surface as the car rotates,
    // rather than swimming across it.
    float scan = 0.5 + 0.5 * sin(vHoloWorldPos.y * uScanlineDensity - uTime * 3.0);
    scan = smoothstep(0.55, 1.0, scan) * 0.16;

    // Below full materialization the surface is more hologram than car; above it, the reverse.
    float solidity = smoothstep(0.55, 1.0, uMaterialize);
    vec3 holo = uHoloColor * (0.35 + fresnel * 1.4 + scan);
    gl_FragColor.rgb = mix(holo, gl_FragColor.rgb, solidity);

    // Rim light persists after materialization so the vehicle keeps reading as a projection.
    gl_FragColor.rgb += uHoloColor * fresnel * mix(1.2, 0.28, solidity);

    // The leading edge of the dissolve glows brightly enough to bloom (NFR-VIS-1).
    float band = 1.0 - smoothstep(0.0, 0.08, edge);
    gl_FragColor.rgb += uHoloColor * band * 2.6;

    // Emissive surfaces respond to engine intensity through the one shared uniform (FR-ENG-6).
    gl_FragColor.rgb += uHoloColor * uEngineIntensity * uEmissiveBoost;

    // Hover and selection feedback, written per draw call (FR-SEL-3/4).
    gl_FragColor.rgb += uHoloColor * uHighlight * (0.30 + fresnel * 0.9);
  }
`;

export interface PatchResult {
  /** Materials that were successfully patched. */
  readonly patched: readonly MeshStandardMaterial[];
  /** True when every material compiled with the injected chunks (AV-3). */
  readonly ok: boolean;
}

/**
 * Patches every material on the rig and wires per-object highlight writes.
 *
 * @param dissolveMinY  Local-space Y of the model's lowest point.
 * @param dissolveHeight Local-space height, so the sweep is normalized regardless of model scale.
 */
export function patchVehicleMaterials(
  root: Object3D,
  materials: readonly MeshStandardMaterial[],
  uniforms: HologramUniforms,
  dissolveMinY: number,
  dissolveHeight: number,
): PatchResult {
  const shared = {
    uMaterialize: uniforms.uMaterialize,
    uEngineIntensity: uniforms.uEngineIntensity,
    uTime: uniforms.uTime,
    uFresnelPower: uniforms.uFresnelPower,
    uScanlineDensity: uniforms.uScanlineDensity,
    uHoloColor: {
      value: [
        uniforms.uHoloColor.value.r,
        uniforms.uHoloColor.value.g,
        uniforms.uHoloColor.value.b,
      ],
    },
    uDissolveMinY: { value: dissolveMinY },
    uDissolveHeight: { value: dissolveHeight },
  };

  const patched: MeshStandardMaterial[] = [];
  let ok = true;

  for (const material of materials) {
    const target = material;

    target.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared);
      /* Per-object uniforms: defaults here, overwritten in `onBeforeRender`. */
      shader.uniforms['uHighlight'] = { value: 0 };
      shader.uniforms['uEmissiveBoost'] = { value: 0 };

      const beforeVertex = shader.vertexShader;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_HEADER}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);

      const beforeFragment = shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_HEADER}`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${FRAGMENT_BODY}`);

      /* AV-3: if an upstream chunk name changes, the replace silently does nothing and the
         hologram quietly disappears. Detecting it here turns a mystery into a message. */
      if (shader.vertexShader === beforeVertex || shader.fragmentShader === beforeFragment) {
        ok = false;
        console.error(
          '[HoloGarage] AV-3: shader injection points not found on this Three.js version. ' +
            'The hologram material will render as plain PBR.',
        );
      }

      target.userData['hologramShader'] = shader;
    };

    /* Forces a recompile so the patch applies to already-uploaded materials. */
    target.needsUpdate = true;
    patched.push(target);
  }

  bindHighlightWrites(root, uniforms);
  return { patched, ok };
}

/**
 * Writes the per-object highlight and emissive-boost uniforms immediately before each draw.
 *
 * Shared materials mean a uniform set once per frame would apply to every part. Three.js calls
 * `onBeforeRender` per object, per draw, which is exactly the granularity needed.
 */
function bindHighlightWrites(root: Object3D, uniforms: HologramUniforms): void {
  forEachMesh(root, (mesh) => {
    mesh.onBeforeRender = () => {
      for (const material of materialsOf(mesh)) {
        /* `userData` is `Record<string, any>`; routing through `unknown` keeps the narrowing
           explicit instead of letting an implicit `any` through. */
        const stored: unknown = material.userData['hologramShader'];
        const shader = stored as HologramShader | undefined;
        if (shader === undefined) continue;

        const index = (mesh.userData['partIndex'] as number | undefined) ?? -1;
        const hovered = uniforms.uHoveredPart.value === index ? 0.55 : 0;
        const selected = uniforms.uSelectedPart.value === index ? 1 : 0;

        const highlightUniform = shader.uniforms['uHighlight'];
        if (highlightUniform !== undefined) highlightUniform.value = Math.max(hovered, selected);

        const emissiveUniform = shader.uniforms['uEmissiveBoost'];
        if (emissiveUniform !== undefined) {
          emissiveUniform.value = (mesh.userData['emissiveBoost'] as number | undefined) ?? 0;
        }
      }
    };
  });
}

/** Tags a subtree so its materials respond to engine intensity (FR-ENG-2/6). */
export function markEmissive(node: Object3D, boost: number): void {
  node.traverse((child) => {
    child.userData['emissiveBoost'] = boost;
  });
}

/** Tags a subtree with its part index so highlight writes can identify it (FR-SEL-3/4). */
export function tagPartIndex(node: Object3D, index: number): void {
  node.traverse((child) => {
    child.userData['partIndex'] = index;
  });
}

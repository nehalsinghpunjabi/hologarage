import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color } from 'three';
import { QUALITY_SETTINGS } from '../config/quality.config';
import { PARTICLE_CONFIG } from '../config/scene.config';
import { useServices } from '../hooks/services';
import { useAppStore } from '../state/store';

/**
 * The ambient mote field (FR-CAM-4, NFR-PRF-4, B-16).
 *
 * ## Entirely GPU-driven
 *
 * Positions are uploaded once and never touched again. All motion — the slow rise, the wrap at
 * the volume boundary, the lateral sway — is computed in the vertex shader from a single
 * `uTime` uniform written once per frame by the environment clock.
 *
 * The alternative, updating a position buffer on the CPU, would cost thousands of writes plus a
 * buffer re-upload every frame, and would fail B-16 (which makes CPU-side particle updates an
 * automatic failure regardless of count) and B-14 simultaneously. As written, the field costs
 * **one draw call and zero CPU time per frame**, so the tier-scaled counts are free to be
 * generous.
 *
 * Particles fade out as they approach the volume boundary, so wrapping is invisible. Without
 * that, motes would visibly pop from ceiling to floor.
 */

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uScale;
  uniform vec3  uVolume;
  uniform float uRise;
  uniform float uSway;
  uniform float uSwayPeriod;

  attribute float aPhase;
  attribute float aSpeed;

  varying float vFade;

  const float TAU = 6.28318530718;

  void main() {
    vec3 pos = position;

    // Rise and wrap within the volume. Adding the phase offset staggers the field so particles
    // do not cross the boundary in unison.
    float span = uVolume.y * 2.0;
    float y = mod(pos.y + uVolume.y + uTime * uRise * aSpeed + aPhase * span, span) - uVolume.y;
    pos.y = y;

    float t = uTime / uSwayPeriod * TAU + aPhase * TAU;
    pos.x += sin(t) * uSway;
    pos.z += cos(t * 0.83) * uSway;

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;

    // Perspective-correct point size, matching how PointsMaterial sizes attenuated points.
    gl_PointSize = uSize * uScale / max(-mv.z, 0.001);

    vFade = 1.0 - smoothstep(uVolume.y * 0.55, uVolume.y, abs(y));
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3  uColor;
  uniform float uOpacity;

  varying float vFade;

  void main() {
    vec2 offset = gl_PointCoord - 0.5;
    float dist = length(offset);
    if (dist > 0.5) discard;

    float soft = 1.0 - smoothstep(0.12, 0.5, dist);
    gl_FragColor = vec4(uColor, uOpacity * vFade * soft);
  }
`;

export function AmbientParticles() {
  const tier = useAppStore((state) => state.tier);
  const count = QUALITY_SETTINGS[tier].ambientParticles;
  const { environmentClock } = useServices();

  const drawingHeight = useThree((state) => state.size.height);
  const pixelRatio = useThree((state) => state.viewport.dpr);

  const geometry = useMemo(() => {
    const { volume } = PARTICLE_CONFIG;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() * 2 - 1) * volume.x;
      positions[i * 3 + 1] = (Math.random() * 2 - 1) * volume.y;
      positions[i * 3 + 2] = (Math.random() * 2 - 1) * volume.z;
      phases[i] = Math.random();
      /* A spread of speeds keeps the field from reading as a single translating sheet. */
      speeds[i] = 0.45 + Math.random() * 1.1;
    }

    const buffer = new BufferGeometry();
    buffer.setAttribute('position', new BufferAttribute(positions, 3));
    buffer.setAttribute('aPhase', new BufferAttribute(phases, 1));
    buffer.setAttribute('aSpeed', new BufferAttribute(speeds, 1));
    return buffer;
  }, [count]);

  /* Created once and mutated: the environment clock holds a reference to `uTime` and writes
     through it, so replacing the uniforms object would silently orphan the clock. */
  const uniforms = useRef({
    uTime: { value: 0 },
    uSize: { value: PARTICLE_CONFIG.size },
    uScale: { value: 400 },
    uVolume: {
      value: [PARTICLE_CONFIG.volume.x, PARTICLE_CONFIG.volume.y, PARTICLE_CONFIG.volume.z],
    },
    uRise: { value: PARTICLE_CONFIG.riseSpeed },
    uSway: { value: PARTICLE_CONFIG.swayAmplitude },
    uSwayPeriod: { value: PARTICLE_CONFIG.swayPeriodMs / 1000 },
    uColor: { value: new Color(PARTICLE_CONFIG.color) },
    uOpacity: { value: PARTICLE_CONFIG.opacity },
  }).current;

  useEffect(() => environmentClock.add(uniforms.uTime), [environmentClock, uniforms]);

  useEffect(() => {
    /* Point size is in device pixels, so it must track both viewport height and pixel ratio —
       otherwise motes change apparent size when the window resizes or the tier changes DPR. */
    uniforms.uScale.value = (drawingHeight * pixelRatio) / 2;
  }, [drawingHeight, pixelRatio, uniforms]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <points geometry={geometry} frustumCulled={false}>
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        transparent
        /* Additive motes must not occlude one another or write depth — doing so would punch
           holes in whatever is behind them. */
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </points>
  );
}

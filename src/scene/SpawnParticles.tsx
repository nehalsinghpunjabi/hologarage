import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import { BufferAttribute, BufferGeometry, Color, ShaderMaterial, type Points } from 'three';
import { PARTICLE_BUDGET } from '../config/performance.config';
import { QUALITY_SETTINGS } from '../config/quality.config';
import { SPAWN_PARTICLES } from '../config/scene.config';
import { useServices } from '../hooks/services';
import { sampleSurface } from '../models/sampleSurface';
import { useAppStore } from '../state/store';

/**
 * The particles the car is made from (FR-SPN-1, NFR-PRF-4, B-16).
 *
 * Every particle has a place on the car's surface. It starts scattered in a cloud, is drawn in to an
 * orbiting shell, spirals down onto its place, and is replaced by the real surface as that rises past
 * it. A third of them then ride the energy pulse outward.
 *
 * All of it happens in the vertex shader from four numbers the spawn timeline produces, so a frame costs
 * one draw call and no CPU, and between spawns nothing is drawn at all.
 */
const VERTEX_SHADER = /* glsl */ `
  uniform float uGather;
  uniform float uSpiral;
  uniform float uMaterialize;
  uniform float uPulse;
  uniform float uSize;
  uniform float uViewportHeight;
  uniform float uHeight;

  attribute vec4 aSeed;

  varying float vAlpha;

  const float TAU = 6.28318530718;

  void main() {
    vec3 place = position;

    // Where it comes from: a random direction, some way beyond the car.
    float azimuth = aSeed.x * TAU;
    float up = aSeed.y * 1.6 - 0.6;
    vec3 cloud = vec3(cos(azimuth), up, sin(azimuth)) * (0.28 + aSeed.z * 0.42);

    // Gathered, it orbits just outside its place; the spiral closes the gap.
    float swirl = (1.0 - uSpiral) * (2.4 + aSeed.w * 1.6) + (1.0 - uGather) * 1.2;
    float reach = 1.0 + (1.0 - uSpiral) * (0.25 + aSeed.z * 0.35);
    float s = sin(swirl);
    float c = cos(swirl);
    vec3 shell = vec3(place.x * reach, place.y + (1.0 - uSpiral) * (aSeed.y - 0.3) * 0.1, place.z * reach);
    vec3 p = mix(cloud, shell, uGather);
    p.xz = mat2(c, s, -s, c) * p.xz;

    // Hands over to the solid surface as it sweeps up. Must match the sweep in MaterialPatcher.
    float sweep = uMaterialize * 1.25 - 0.15;
    float above = place.y / uHeight - sweep;
    float alpha = smoothstep(0.0, 0.25, uGather) * smoothstep(-0.03, 0.05, above);

    // The pulse: a ring leaving along the ground.
    float rides = step(aSeed.w, 0.34) * step(0.0001, uPulse);
    vec2 outward = vec2(cos(azimuth), sin(azimuth) * 1.25);
    vec3 ring = vec3(outward.x, 0.0, outward.y) * (0.1 + uPulse * (0.3 + aSeed.z * 0.06));
    ring.y = 0.01 + aSeed.y * 0.015;
    p = mix(p, ring, rides);
    alpha = mix(alpha, (1.0 - uPulse) * 0.9, rides);

    vec4 view = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * view;
    // uSize is a diameter in metres.
    gl_PointSize = max(uSize * (0.6 + aSeed.z * 0.8) * uViewportHeight * 0.5 * projectionMatrix[1][1] / -view.z, 1.0);
    if (alpha <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlpha = alpha;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;

  void main() {
    float distance = length(gl_PointCoord - 0.5);
    if (distance > 0.5) discard;
    float core = 1.0 - smoothstep(0.1, 0.5, distance);
    gl_FragColor = vec4(uColor, vAlpha * core);
  }
`;

const MAX_PARTICLES = PARTICLE_BUDGET.spawn.high;

export function SpawnParticles() {
  const { vehicle, vehicleNodes, spawn } = useServices();
  const count = QUALITY_SETTINGS[useAppStore((state) => state.tier)].spawnParticles;
  const viewportHeight = useThree((state) => state.size.height * state.viewport.dpr);
  const [geometry, setGeometry] = useState<BufferGeometry | null>(null);

  useEffect(
    () =>
      vehicle.onReady((rig) => {
        const seeds = Float32Array.from({ length: MAX_PARTICLES * 4 }, Math.random);
        const created = new BufferGeometry();
        created.setAttribute(
          'position',
          new BufferAttribute(sampleSurface(rig.root, MAX_PARTICLES), 3),
        );
        created.setAttribute('aSeed', new BufferAttribute(seeds, 4));
        created.computeBoundingBox();
        setGeometry(created);
      }),
    [vehicle],
  );

  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => geometry?.setDrawRange(0, count), [geometry, count]);

  /* Built here rather than as a JSX element: React Three Fiber copies uniforms given as a prop, and a
     copy never hears from the spawn system again. */
  const { material, uniforms } = useMemo(() => {
    const uniforms = {
      ...spawn.uniforms,
      uSize: { value: SPAWN_PARTICLES.size },
      uViewportHeight: { value: 1 },
      uHeight: { value: 1 },
      uColor: {
        value: new Color(SPAWN_PARTICLES.color).multiplyScalar(SPAWN_PARTICLES.brightness),
      },
    };
    return {
      uniforms,
      material: new ShaderMaterial({
        uniforms,
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
      }),
    };
  }, [spawn]);
  useEffect(
    () => () => {
      material.dispose();
    },
    [material],
  );
  useEffect(() => {
    uniforms.uViewportHeight.value = viewportHeight;
    uniforms.uHeight.value = geometry?.boundingBox?.max.y ?? 1;
  }, [uniforms, viewportHeight, geometry]);

  if (geometry === null) return null;
  return (
    <points
      ref={(points: Points | null) => {
        vehicleNodes.particles = points;
      }}
      geometry={geometry}
      material={material}
      frustumCulled={false}
      visible={false}
    />
  );
}

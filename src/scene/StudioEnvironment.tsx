import { Environment, Lightformer } from '@react-three/drei';
import { QUALITY_SETTINGS } from '../config/quality.config';
import { AMBIENT_LIGHT, ENVIRONMENT_CONFIG, KEY_LIGHT, LIGHTFORMERS } from '../config/scene.config';
import { useAppStore } from '../state/store';

/**
 * The studio lighting rig (FR-AST-8, FR-CAM-4).
 *
 * ## Why there is no HDRI file
 *
 * These area lights are rendered once into a cubemap, which then serves as the scene's
 * environment map. That is a complete implementation of image-based lighting with **no external
 * asset and no network request** — satisfying the no-runtime-CDN rule (FR-ERR-5) without a
 * multi-megabyte `.hdr` in the repository.
 *
 * It is also better for this scene than a generic HDRI would be: the blue holographic key light
 * is authored directly, at a specific position and colour, rather than approximated by whatever
 * a stock environment happens to contain.
 *
 * `frames={1}` bakes the cubemap on the first frame and never again. The rig does not move, so
 * re-rendering it every frame would cost six extra scene renders for an identical result.
 */
export function StudioEnvironment() {
  const tier = useAppStore((state) => state.tier);
  const settings = QUALITY_SETTINGS[tier];

  return (
    <>
      <ambientLight color={AMBIENT_LIGHT.color} intensity={AMBIENT_LIGHT.intensity} />

      {/* Exactly one shadow-casting light. Shadows are typically the largest single cost in a
          dark scene, and a second caster would double it for a barely perceptible gain. */}
      <directionalLight
        color={KEY_LIGHT.color}
        intensity={KEY_LIGHT.intensity}
        position={KEY_LIGHT.position}
        castShadow
        shadow-mapSize-width={settings.shadowMapSize}
        shadow-mapSize-height={settings.shadowMapSize}
        shadow-bias={KEY_LIGHT.shadowBias}
        shadow-normalBias={KEY_LIGHT.shadowNormalBias}
        shadow-camera-left={-KEY_LIGHT.shadowCameraExtent}
        shadow-camera-right={KEY_LIGHT.shadowCameraExtent}
        shadow-camera-top={KEY_LIGHT.shadowCameraExtent}
        shadow-camera-bottom={-KEY_LIGHT.shadowCameraExtent}
        shadow-camera-near={0.1}
        shadow-camera-far={14}
      />

      <Environment resolution={ENVIRONMENT_CONFIG.resolution} frames={1} background={false}>
        {LIGHTFORMERS.map((light) => (
          <Lightformer
            key={light.id}
            form={light.form}
            intensity={light.intensity}
            color={light.color}
            position={[light.position[0], light.position[1], light.position[2]]}
            scale={[light.scale[0], light.scale[1]]}
            rotation={[
              'rotationX' in light ? light.rotationX : 0,
              'rotationY' in light ? light.rotationY : 0,
              0,
            ]}
          />
        ))}
      </Environment>
    </>
  );
}

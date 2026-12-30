import { Canvas } from '@react-three/fiber';
import { useCallback, useState } from 'react';
import { NoToneMapping } from 'three';
import { QUALITY_SETTINGS } from '../config/quality.config';
import { useAppStore } from '../state/store';
import { CameraRig } from './CameraRig';
import { ContextLossGuard } from './ContextLossGuard';
import { Effects } from './Effects';
import { FrameDriver } from './FrameDriver';
import { HologramLighting } from './HologramLighting';
import { SceneDiagnostics } from './SceneDiagnostics';
import { VehicleScene } from './VehicleScene';

/**
 * The 3D scene (FR-BOOT-1, FR-CAM-4).
 *
 * This mounts before any permission is requested and before hand tracking exists, so the user
 * meets a live, drifting environment rather than a blank screen or a permission prompt on grey.
 * A camera denial therefore leaves a working, attractive app instead of an error page.
 *
 * ## Renderer configuration
 *
 * - **Tone mapping disabled here**, applied as the final post pass instead (ARCHITECTURE §12.1).
 *   Enabling both would tone-map twice.
 * - **Antialiasing off.** The scene renders into the composer's targets, so MSAA on the default
 *   framebuffer would cost memory and bandwidth while sampling a surface nothing reads. The
 *   composer does its own multisampling.
 * - **DPR capped by tier.** Pixel ratio is the single highest-leverage render lever and the
 *   least perceptible to reduce (PERFORMANCE_BUDGET §3).
 */
export function SceneRoot() {
  const tier = useAppStore((state) => state.tier);
  const settings = QUALITY_SETTINGS[tier];

  /* Bumped on context restore to rebuild the effect chain's render targets, which — unlike
     geometries and textures — Three.js cannot re-upload for us. */
  const [contextGeneration, setContextGeneration] = useState(0);
  const handleContextRestored = useCallback(() => {
    setContextGeneration((generation) => generation + 1);
  }, []);

  return (
    <Canvas
      className="scene-canvas"
      /* Shadows are off: there is no floor to receive them and no room to ground the car in. A
         shadow map would be a second full render of 660 meshes to sample a surface that no longer
         exists — the single largest saving from going camera-first. */
      shadows={false}
      frameloop="always"
      dpr={[1, settings.maxPixelRatio]}
      gl={{
        antialias: false,
        /* The canvas composites over the webcam feed, so it must carry alpha. */
        alpha: true,
        powerPreference: 'high-performance',
        toneMapping: NoToneMapping,
      }}
      onCreated={({ gl }) => {
        /* Fully transparent clear. Anything opaque here would paint over the user. */
        gl.setClearColor(0x000000, 0);
      }}
    >
      {/* No fog and no environment: fog tints the empty background, which is now the person in
          front of the camera, and would wash them out from the edges inward. */}

      <FrameDriver />
      <CameraRig />
      <HologramLighting />
      <VehicleScene />

      <SceneDiagnostics />
      <ContextLossGuard onRestored={handleContextRestored} />

      <Effects key={contextGeneration} />
    </Canvas>
  );
}

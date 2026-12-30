import { Canvas } from '@react-three/fiber';
import { useCallback, useState } from 'react';
import { NoToneMapping } from 'three';
import { CameraRig } from './CameraRig';
import { ContextLossGuard } from './ContextLossGuard';
import { Effects } from './Effects';
import { FrameDriver } from './FrameDriver';
import { HologramLighting } from './HologramLighting';
import { PixelBudget } from './PixelBudget';
import { SceneDiagnostics } from './SceneDiagnostics';
import { VehicleScene } from './VehicleScene';

/**
 * The 3D scene (FR-BOOT-1, FR-CAM-4).
 *
 * A transparent canvas over the webcam feed, holding the car and nothing else. It mounts before the
 * camera is asked for and does not depend on it.
 *
 * ## Renderer configuration
 *
 * - **Tone mapping disabled here**, applied as the final post pass instead (ARCHITECTURE §12.1).
 *   Enabling both would tone-map twice.
 * - **Antialiasing off.** The scene renders into the composer's targets, so MSAA on the default
 *   framebuffer would cost memory and bandwidth while sampling a surface nothing reads. The
 *   composer does its own multisampling.
 * - **Resolution** is set by `PixelBudget`.
 */
export function SceneRoot() {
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
         shadow map would be a second full render of the car to darken a surface that does not exist. */
      shadows={false}
      frameloop="always"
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

      <PixelBudget />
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

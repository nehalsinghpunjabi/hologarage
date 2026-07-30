import { PerspectiveCamera } from '@react-three/drei';
import { useEffect, useRef } from 'react';
import type { Group, PerspectiveCamera as ThreePerspectiveCamera } from 'three';
import { SCENE_CAMERA } from '../config/scene.config';
import { useServices } from '../hooks/services';
import { CameraDriftSystem } from '../systems/CameraDriftSystem';

/**
 * The camera and its drift rig (FR-CAM-1/3).
 *
 * The camera sits at the local origin of a parent group; the group is what moves. Each node in
 * the scene graph has exactly one writing system (ARCHITECTURE.md §6.3), so separating the two
 * means the camera's own transform stays free for anything that needs it later — and the drift
 * system never has to compose its effect with another system's matrix.
 */
export function CameraRig() {
  const { orchestrator } = useServices();
  const rigRef = useRef<Group>(null);
  const cameraRef = useRef<ThreePerspectiveCamera>(null);

  useEffect(() => {
    const rig = rigRef.current;
    const camera = cameraRef.current;
    if (rig === null || camera === null) return;

    return orchestrator.register(new CameraDriftSystem(rig, camera));
  }, [orchestrator]);

  return (
    <group ref={rigRef} position={SCENE_CAMERA.position}>
      <PerspectiveCamera
        ref={cameraRef}
        makeDefault
        fov={SCENE_CAMERA.fov}
        near={SCENE_CAMERA.near}
        far={SCENE_CAMERA.far}
      />
    </group>
  );
}

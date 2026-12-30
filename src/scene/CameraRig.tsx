import { PerspectiveCamera } from '@react-three/drei';
import { useEffect, useRef } from 'react';
import type { PerspectiveCamera as ThreePerspectiveCamera } from 'three';
import { SCENE_CAMERA } from '../config/scene.config';
import { useServices } from '../hooks/services';

/**
 * The scene camera, published to `stage` so hand positions can be projected through it.
 *
 * It does not move. The garage had a slow cinematic drift here; over a webcam feed that never moves,
 * any motion of this camera makes the car slide across the picture on its own.
 * (`CameraDriftSystem` is kept, unregistered, for a scene with a room in it.)
 */
export function CameraRig() {
  const { stage } = useServices();
  const cameraRef = useRef<ThreePerspectiveCamera>(null);

  useEffect(() => {
    stage.camera = cameraRef.current;
    return () => {
      stage.camera = null;
    };
  }, [stage]);

  return (
    <PerspectiveCamera
      ref={cameraRef}
      makeDefault
      position={SCENE_CAMERA.position}
      fov={SCENE_CAMERA.fov}
      near={SCENE_CAMERA.near}
      far={SCENE_CAMERA.far}
    />
  );
}

import { useEffect, useRef } from 'react';
import type { Group } from 'three';
import { SPATIAL_CONFIG } from '../config/spatial.config';
import { useServices } from '../hooks/services';
import { SpawnParticles } from './SpawnParticles';

/**
 * The vehicle's transform chain (ARCHITECTURE.md §6.3).
 *
 * React declares the nodes; systems mutate them. No `useState` holds a transform, and no
 * `useFrame` appears here — the chain is published to `vehicleNodes` and the orchestrator's
 * ordered systems drive it (ADR-4).
 *
 * The loaded rig is attached under `VehicleOrientation` once it arrives, which is asynchronous
 * relative to this mount.
 */
export function VehicleScene() {
  const { vehicle, vehicleNodes } = useServices();

  const anchorRef = useRef<Group>(null);
  const floatRef = useRef<Group>(null);
  const orientationRef = useRef<Group>(null);

  useEffect(() => {
    vehicleNodes.anchor = anchorRef.current;
    vehicleNodes.float = floatRef.current;
    vehicleNodes.orientation = orientationRef.current;
    return () => {
      vehicleNodes.anchor = null;
      vehicleNodes.float = null;
      vehicleNodes.orientation = null;
    };
  }, [vehicleNodes]);

  useEffect(() => {
    return vehicle.onReady((rig) => {
      const parent = orientationRef.current;
      if (parent === null) return;
      parent.add(rig.root);
    });
  }, [vehicle]);

  return (
    <group
      ref={anchorRef}
      name="HologramAnchor"
      position={[0, SPATIAL_CONFIG.neutralHoverHeight, 0]}
    >
      <group ref={floatRef} name="FloatOffset">
        <group ref={orientationRef} name="VehicleOrientation">
          <SpawnParticles />
        </group>
      </group>
    </group>
  );
}

import { Grid, MeshReflectorMaterial } from '@react-three/drei';
import { QUALITY_SETTINGS } from '../config/quality.config';
import { FLOOR_CONFIG, GRID_CONFIG } from '../config/scene.config';
import { useAppStore } from '../state/store';

/**
 * The reflective garage floor and its grid (FR-CAM-4/5, NFR-VIS-4).
 *
 * ## Blur is not decoration
 *
 * `MeshReflectorMaterial` renders the scene a second time into a target, so its resolution is a
 * direct, measurable cost (B-2) — hence the per-tier resolution. The heavy blur is a *quality*
 * decision as much as a performance one: mirror-sharp floor reflections read as cheap, whereas a
 * blurred reflection reads as a polished concrete surface, which is what this scene wants.
 *
 * The grid sits a couple of millimetres above the reflective plane. Co-planar geometry would
 * z-fight, and at grazing camera angles that shimmer is extremely visible.
 */
export function GarageFloor() {
  const tier = useAppStore((state) => state.tier);
  const settings = QUALITY_SETTINGS[tier];

  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position-y={FLOOR_CONFIG.y} receiveShadow>
        <planeGeometry args={[FLOOR_CONFIG.size, FLOOR_CONFIG.size]} />
        <MeshReflectorMaterial
          resolution={settings.reflectionResolution}
          blur={[...FLOOR_CONFIG.blur]}
          mixBlur={FLOOR_CONFIG.mixBlur}
          mixStrength={FLOOR_CONFIG.mixStrength}
          depthScale={FLOOR_CONFIG.depthScale}
          minDepthThreshold={FLOOR_CONFIG.minDepthThreshold}
          maxDepthThreshold={FLOOR_CONFIG.maxDepthThreshold}
          roughness={FLOOR_CONFIG.roughness}
          metalness={FLOOR_CONFIG.metalness}
          color={FLOOR_CONFIG.color}
          mirror={0.42}
        />
      </mesh>

      <Grid
        position-y={GRID_CONFIG.y}
        args={[FLOOR_CONFIG.size, FLOOR_CONFIG.size]}
        cellSize={GRID_CONFIG.cellSize}
        cellThickness={GRID_CONFIG.cellThickness}
        cellColor={GRID_CONFIG.cellColor}
        sectionSize={GRID_CONFIG.sectionSize}
        sectionThickness={GRID_CONFIG.sectionThickness}
        sectionColor={GRID_CONFIG.sectionColor}
        fadeDistance={GRID_CONFIG.fadeDistance}
        fadeStrength={GRID_CONFIG.fadeStrength}
        infiniteGrid
      />
    </>
  );
}

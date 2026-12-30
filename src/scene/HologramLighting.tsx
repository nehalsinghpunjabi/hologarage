/**
 * The minimal lighting a holographic vehicle needs, with no room around it.
 *
 * `StudioEnvironment` lit a garage: key, fill and rim lights plus a shadow-casting source and an
 * environment map, all sized to a space that no longer exists. Over a webcam feed most of that is
 * invisible work — nothing receives the shadows, and the environment reflections read as a room
 * the viewer cannot see.
 *
 * What remains is what the hologram actually reads from:
 *
 * - **Ambient** so no surface is fully black. The hologram shader adds its own fresnel rim and
 *   scanlines on top of the lit result, so the PBR pass only has to avoid crushing to zero.
 * - **Two directionals**, opposed and shadowless, to keep body panels legible as curved surfaces.
 *   Without any directional term a metallic surface with no environment map renders flat.
 *
 * Directional lights cost nothing per frame once uploaded — no shadow map, no extra pass. This is
 * three lights and zero render targets, against the previous chain's shadow pass over 660 meshes.
 */
export function HologramLighting() {
  return (
    <>
      <ambientLight intensity={1.15} color="#9fc6ff" />
      <directionalLight position={[2.5, 4, 3]} intensity={2.2} color="#cfe4ff" castShadow={false} />
      <directionalLight
        position={[-3, 1.5, -2]}
        intensity={0.9}
        color="#4f7fd0"
        castShadow={false}
      />
    </>
  );
}

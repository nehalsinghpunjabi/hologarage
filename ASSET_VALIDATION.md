# Vehicle Asset Validation Report

| Field          | Value                                                 |
| -------------- | ----------------------------------------------------- |
| Source         | `2015_koenigsegg_agera_rs.glb`                        |
| Archived at    | `C:\Scripts\Koeniggsegg\2015_koenigsegg_agera_rs.glb` |
| Adapted output | `public/models/agera.glb`                             |
| Date           | 2026-07-30                                            |
| Milestone      | 8                                                     |

---

## 1. Source inspection

| Property                | Value                                                                             |
| ----------------------- | --------------------------------------------------------------------------------- |
| Format                  | glTF 2.0 binary, 10.63 MB                                                         |
| Generator               | Sketchfab 16.44.0 (from an FBX named `Final_Full.fbx`)                            |
| Extensions used         | `KHR_materials_specular`, `KHR_materials_clearcoat`, `KHR_materials_transmission` |
| Extensions **required** | none — safe to load without extension support                                     |
| Nodes                   | 1,333                                                                             |
| Meshes / primitives     | 660 / 660 (all `TRIANGLES`)                                                       |
| Vertices                | 146,742                                                                           |
| Triangles               | **175,040**                                                                       |
| Materials               | 19                                                                                |
| Textures / images       | 12 / 12 (9.58 MB of the binary chunk)                                             |
| Animations              | **none**                                                                          |
| Skins, cameras          | none                                                                              |

### Vertex attributes

| Count | Attributes                                          |
| ----- | --------------------------------------------------- |
| 380   | `COLOR_0, NORMAL, POSITION, TANGENT, TEXCOORD_0`    |
| 169   | `COLOR_0, NORMAL, POSITION, TEXCOORD_0, TEXCOORD_1` |
| 108   | `COLOR_0, NORMAL, POSITION, TEXCOORD_0`             |
| 3     | (minor variants)                                    |

UVs are present on every primitive; tangents on 380. Nothing is missing for PBR rendering.

### Dimensions

Bounding box `0.0563 × 0.0289 × 0.1104` world units — length along **+Z**, width **X**, height **Y**.
Proportions (1.00 : 0.51 : 0.26) are correct for a hypercar. The absolute scale is irrelevant:
`NormalizationPass` scales the longest axis to 0.35 m per FR-SPC-6.

---

## 2. How the source is organised — and why that matters

The asset is grouped **by material, not by part**. Under `RootNode`:

| Group               | Meshes | Triangles | Contents                                                                                  |
| ------------------- | ------ | --------- | ----------------------------------------------------------------------------------------- |
| `Wheel1A_3D`        | 544    | 13,292    | All four wheels, as `polySurfaceN` fragments                                              |
| `Body_lodA`         | 16     | 143,362   | One mesh per material: Coloured, Interior, Carbon, Window, Light, Engine, Grilles, Badge… |
| `Common`            | 98     | 1,252     | All four brake calipers                                                                   |
| `body:Kit1_Paint_…` | 2      | 17,134    | Painted body shell                                                                        |

Leaf nodes are Maya auto-names (`polySurface1`, `polySurface2`, …). **There is no node named
"door", "steering wheel" or "exhaust", and there are no animation clips.**

So automatic adaptation cannot rely on names. Two other routes were tested.

### Connectivity analysis

Every large mesh was welded by quantized position (glTF duplicates vertices at UV seams, so raw
index connectivity over-fragments) and decomposed into connected shells:

| Mesh                | Triangles | Shells |
| ------------------- | --------- | ------ |
| `Coloured_Geo_lodA` | 42,725    | 562    |
| `Interior_Geo_lodA` | 32,746    | 740    |
| `Carbon1M_Geo_lodA` | 22,714    | 134    |
| `body:Kit1_Paint_…` | 14,306    | 43     |
| `Light_Geo_lodA`    | 4,086     | 131    |
| `Window_Geo_lodA`   | 2,332     | 18     |

**The geometry is cleanly separable.** Shells appear in exact mirrored L/R pairs, and a test of the
candidate door region across all six body meshes found **256 shells inside it and zero straddling
its boundary** — no shell would need to be cut.

That is the important distinction for what follows: the obstacle is not topology.

---

## 3. Automatic adaptation — what was done

`build/adaptVehicle.mjs` restructures the asset offline. It is a **pure JSON transform**: it
creates group nodes and reparents existing ones. The binary chunk is copied through untouched.

Mesh nodes were clustered into plan-view quadrants of the car:

| Group               | Nodes | Pivot (normalized, car length = 1) |
| ------------------- | ----- | ---------------------------------- |
| `wheelFrontLeft`    | 136   | (−0.196, −0.052, +0.290)           |
| `wheelFrontRight`   | 136   | (+0.196, −0.052, +0.290)           |
| `wheelRearLeft`     | 136   | (−0.188, −0.048, −0.322)           |
| `wheelRearRight`    | 136   | (+0.188, −0.048, −0.322)           |
| `caliperFrontLeft`  | 23    | (−0.198, −0.053, +0.252)           |
| `caliperFrontRight` | 23    | (+0.198, −0.053, +0.252)           |
| `caliperRearLeft`   | 26    | (−0.192, −0.048, −0.323)           |
| `caliperRearRight`  | 26    | (+0.192, −0.048, −0.323)           |

The clustering is **exactly symmetric** — 136 / 136 / 136 / 136 for wheels and 23 / 23 / 26 / 26 for
calipers (the rear pair carries the extra parking caliper, matching the two source nodes actually
named `Calliper Rear L` / `Calliper Rear R`). Perfect symmetry across an unsupervised spatial split
is strong evidence the clustering is correct.

Groups `body`, `bodyPaint` and `lights` were renamed for the resolver.

### Pivots

Each group sits at its cluster centroid, and every member's matrix is baked as
`translate(−origin) · localUnderParent`, expressed in the **attach target's local space**. Rotating
a wheel group therefore spins it about its own axle rather than the car's origin.

An earlier revision baked world matrices directly, which applied `RootNode`'s ancestor chain twice
and lifted the wheels by 0.4 mm. Caught by the bounds check below.

### Verification

| Check        | Source  | Adapted | Result                            |
| ------------ | ------- | ------- | --------------------------------- |
| Triangles    | 175,040 | 175,040 | match                             |
| Vertices     | 146,742 | 146,742 | match                             |
| Mesh nodes   | 660     | 660     | match                             |
| Materials    | 19      | 19      | match                             |
| Images       | 12      | 12      | match                             |
| Nodes        | 1,333   | 1,341   | +8 groups                         |
| World bounds | —       | —       | **identical to 8 decimal places** |
| Binary chunk | —       | —       | **byte-identical**                |

Geometry, UVs, normals, tangents, vertex colours, materials, textures and compression are
bit-for-bit unchanged. This step cannot have degraded visual quality.

---

## 4. Contract coverage

Against the asset contract in `PROJECT_SPEC.md` §9.2:

| Part                      | Required | Status                                                       |
| ------------------------- | -------- | ------------------------------------------------------------ |
| Body / chassis            | **yes**  | ✅ `body` + `bodyPaint`                                      |
| Wheels ×4                 | no       | ✅ automatically separated, pivots established               |
| Brake calipers ×4         | no       | ✅ automatically separated, pivots established               |
| Headlights / brake lights | no       | ⚠️ present as one `lights` node; front and rear share a mesh |
| Doors, hood, engine cover | no       | ✅ separated by `build/splitPanels.mjs` — see §5             |
| Steering wheel            | no       | ❌ inside `Interior_Geo_lodA`; not separated                 |
| Exhaust                   | no       | ❌ inside the carbon meshes; same class of problem           |

Every required part is present. The absent optional parts disable only their own feature and are
reported by the validator, never thrown (FR-AST-7).

**No animation clips exist**, so FR-AST-6 does not apply and all articulation is procedural.

---

## 5. Doors, hood and engine cover

An earlier version of this section called these impossible to separate without hours of Blender work. That
was wrong. It showed that no triangle joins a door to the car, and then stopped, because deciding which
shells make up "the door" seemed to need a person looking at the result. Rendering the candidates settled
it.

`build/agera.panels.json` records the decision: which triangles of each merged mesh belong to which panel.
`build/splitPanels.mjs` moves them into groups of their own, on their hinges. All 175,040 triangles come out
exactly where they went in.

    node build/splitPanels.mjs <adapted.glb> public/models/agera.glb

Choices worth knowing:

- A door takes its skin, inner panel, glass, mirror and door card. The hinge arm stays on the body.
- The rear clamshell and the side intake are one shell. It is cut along the crease between them, and the
  intake stays on the body; otherwise its long front blade stands up like a spike when the cover opens.
- The door motion is an approximation of the real dihedral mechanism: out by 30 cm, then upright about the
  front corner.

The manifest refers to triangles by number, so it fits this file only. The script stops if a mesh is missing.

The steering wheel, exhaust and separate front and rear lights could be done the same way.

---

## 6. Budget impact

| Budget              | Measured                     | Threshold            | Status                                                      |
| ------------------- | ---------------------------- | -------------------- | ----------------------------------------------------------- |
| B-10 triangles      | 175,040 in the source mesh   | 1.0 M rendered/frame | ok, with headroom for shadow and reflection passes          |
| B-11 texture memory | 9.58 MB compressed in-file   | 256 MB               | measured properly at upload in §Milestone 8 instrumentation |
| B-8 vehicle ready   | to be measured on first load | 3.0 s                | asset is 10.76 MB, uncompressed geometry                    |

The asset is **not** Draco or Meshopt compressed and its textures are PNG/JPEG rather than KTX2.
Both are worth revisiting in Milestone 15 against B-8 and B-11; neither blocks Milestone 8.

---

## 7. Conclusion

The supplied model is **accepted as the project's official vehicle asset**. It is well-formed,
correctly proportioned, fully UV'd, and requires no extensions to load.

Wheels, calipers and the body were adapted automatically and verified byte-exact. Doors, the
steering wheel and the exhaust require the manual Blender pass described in §5 — approximately
5–8 hours — because assigning their geometry is a labelling and animation-authoring decision that
cannot be made correctly without visual confirmation.

No substitute asset was used, and no geometry was fabricated.

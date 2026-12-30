# `scene/`

The React Three Fiber scene graph, the frame driver, environment, and post-processing.

|                 |             |
| --------------- | ----------- |
| **May import**  | everything  |
| **Imported by** | **nothing** |

## Contents

| Module                 | Purpose                                                   |
| ---------------------- | --------------------------------------------------------- |
| `SceneRoot.tsx`        | The `<Canvas>`, renderer configuration, scene composition |
| `FrameDriver.tsx`      | The application's only `useFrame` (ADR-4)                 |
| `CameraRig.tsx`        | The fixed camera, published for hand placement            |
| `HologramLighting.tsx` | Three shadowless lights                                   |
| `PixelBudget.tsx`      | Caps the drawing buffer by total pixels                   |
| `VehicleScene.tsx`     | The vehicle's transform chain                             |
| `Effects.tsx`          | Post-processing chain                                     |
| `SceneDiagnostics.tsx` | Renderer-dependent instrumentation and metric providers   |
| `ContextLossGuard.tsx` | WebGL context loss and recovery                           |

`StudioEnvironment.tsx`, `GarageFloor.tsx` and `AmbientParticles.tsx` are the original garage. Nothing mounts
them; sections below that discuss fog, floor and reflections apply only to them.

## Why nothing imports it

`scene/` is a source, not a dependency. All React-specific composition terminates here, which is
half of what keeps the dependency graph acyclic — a system never imports a scene component to
notify it; it writes to state or mutates an object the scene already holds.

## Division of responsibility

| React Three Fiber                    | Raw Three.js                          |
| ------------------------------------ | ------------------------------------- |
| declares the scene graph             | everything inside the frame           |
| manages object lifetime and disposal | matrix maths, quaternions, raycasting |
| provides the RAF loop and `useFrame` | material patching, custom uniforms    |
| wires renderer configuration         | instanced buffers, render targets     |

**R3F decides what exists; Three.js decides what it looks like this frame.** No `useState` ever
holds a transform.

## One frame driver (ADR-4, AV-2 verified)

Systems do **not** call `useFrame`. `FrameDriver` registers a single callback at priority 0 and
the orchestrator invokes systems from an explicit ordered list.

R3F stops rendering automatically as soon as any subscriber declares a priority above zero, on
the assumption that subscriber renders instead. `EffectComposer` registers at priority 1 and
does exactly that. **Verified in Milestone 5**: 32 draw calls per frame with the orchestrator at
0 and the composer at 1. `SceneDiagnostics` carries a development-only assertion that logs if
draw calls ever sit at zero, because the failure mode — a black canvas with no error — is
otherwise expensive to diagnose.

## Scene graph nesting

`HologramAnchor → FloatOffset → VehicleOrientation → NormalizationNode → GLTF root`
(added in Milestones 8–9.)

Each node has exactly one writing system, so composition is the scene graph's job rather than
something systems negotiate between themselves. The camera follows the same rule today: the
drift system writes the rig, never the camera.

## Fog: exponential, not raymarched

FR-CAM-4 asks for volumetric fog. This implements **depth-graded exponential fog** (`fogExp2`)
combined with the ambient mote field, not raymarched volumetrics.

Raymarched fog means marching the depth buffer per pixel — tens of samples per fragment at
1080p. Measured against B-2's 8 ms render budget it is not affordable alongside a reflection
pass, a shadow pass and four post effects, and it would consume budget that Milestones 9–13 need
for the vehicle. The exponential fog plus lit motes delivers the depth cue and atmosphere the
requirement is asking for at effectively zero cost.

Recorded as a deliberate deviation, not an oversight. If true volumetrics are wanted later they
need their own budget negotiation.

## Renderer configuration notes

- **Tone mapping is disabled on the renderer** and applied as the final post pass instead.
  Enabling both tone-maps twice — a washed-out, low-contrast result easily mistaken for a
  lighting bug.
- **Antialiasing is off** on the default framebuffer. The scene renders into composer targets, so
  MSAA there would cost memory and bandwidth on a surface nothing samples. The composer does its
  own multisampling.
- **`renderer.info.autoReset` is turned off** by `RenderStatsSystem`. Three.js resets those
  counters on every `render()` call, and the composer calls `render()` per pass — so the default
  behaviour reports the cost of the last post pass, roughly two triangles, instead of the frame.

# `scene/`

The React Three Fiber scene graph, the frame orchestrator, environment, and post-processing.

|                 |             |
| --------------- | ----------- |
| **May import**  | everything  |
| **Imported by** | **nothing** |

**Status:** implemented in Milestone 5. Empty until then.

## Why nothing imports it

`scene/` is a source, not a dependency. All React-specific composition terminates here, which is
half of what keeps the dependency graph acyclic — a system never imports a scene component to
notify it; it writes to state or mutates a rig object the scene already holds.

## Division of responsibility

| React Three Fiber                    | Raw Three.js                          |
| ------------------------------------ | ------------------------------------- |
| declares the scene graph             | everything inside the frame           |
| manages object lifetime and disposal | matrix maths, quaternions, raycasting |
| provides the RAF loop and `useFrame` | material patching, custom uniforms    |
| wires renderer configuration         | instanced buffers, render targets     |

**R3F decides what exists; Three.js decides what it looks like this frame.** No `useState` ever
holds a transform.

## One frame driver (ADR-4)

Systems do **not** call `useFrame`. A single `FrameOrchestrator` registers one callback and
invokes systems from an explicit ordered array, because systems have real ordering dependencies
and R3F executes same-priority callbacks in component _mount_ order — an implicit dependency on
the React tree that breaks silently when a component moves.

The orchestrator runs at priority 0; `EffectComposer` renders at priority 1.

## Scene graph nesting

`HologramAnchor → FloatOffset → VehicleOrientation → NormalizationNode → GLTF root`

Each node has exactly one writing system, so composition is the scene graph's job rather than
something systems negotiate between themselves.

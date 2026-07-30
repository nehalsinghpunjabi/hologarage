# `systems/`

Runtime controllers that execute intents by mutating the scene, plus the composition root.

|                 |                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| **May import**  | `types/`, `config/`, `utils/`, `state/`, `animations/`, `models/`, `intent/`, `gestures/`, `perception/` |
| **Imported by** | `hooks/`, `scene/`                                                                                       |

## Contents

| Module                                                  | Milestone |
| ------------------------------------------------------- | --------- |
| `services.ts` — composition root                        | 4         |
| `SelectionSystem`                                       | 10        |
| `SpawnSystem`                                           | 9         |
| `DoorController`, `WheelController`, `EngineController` | 11–13     |
| `ManipulationSystem`                                    | 10        |
| `QualityController`                                     | 5         |
| `AudioEngine`                                           | 9         |

## Shape of a system

Plain classes with `init` / `update(dt)` / `dispose`, constructed once and held by the
container. **Not hooks, not components** — their lifetime must be independent of React
reconciliation, because a controller midway through an animation must not be destroyed and
rebuilt because a parent re-rendered.

Dependencies arrive as ordinary constructor arguments. No decorators, no reflection, no string
tokens: a system's dependencies are visible in its signature, and a test can construct one with
fakes.

## Hot state lives here

Door angles, wheel angular velocities, engine intensity, grab anchors — all continuous, all
pre-allocated, none of it in the store (ADR-3).

## Ownership rule

**Every animatable channel has exactly one writer per frame.** The scene graph nesting in
ARCHITECTURE §6.3 gives each system its own node so composition is handled by the graph rather
than by systems multiplying matrices and fighting each other.

## Does not belong here

React elements, and any knowledge of how a gesture was detected. Systems consume intents.

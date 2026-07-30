# `animations/`

The motion vocabulary shared by every controller.

|                 |                                           |
| --------------- | ----------------------------------------- |
| **May import**  | `types/`, `config/`, `utils/`             |
| **Imported by** | `models/`, `systems/`, `hooks/`, `scene/` |

**Status:** implemented alongside Milestones 9–13. Empty until then.

## Belongs here

Frame-rate-independent damping and critically-damped springs for scalars, vectors and
quaternions; the GSAP spawn timeline; a thin `AnimationMixer` wrapper.

## Why one place

"Premium motion" has to be one implementation, not seven. Every door, wheel, rotation and
anchor uses the same primitives, which is what makes the whole application feel consistent
rather than like a collection of separately-tuned effects.

## Frame-rate independence is non-negotiable

`current += (target - current) * 0.1` produces different motion at different frame rates, so the
app would feel different on a 144 Hz monitor. The damping formulation here is exponential in
`dt`, giving identical behaviour at any frame rate.

## Technology ownership

| Technology        | Owns                                     | Never used for                         |
| ----------------- | ---------------------------------------- | -------------------------------------- |
| `AnimationMixer`  | channels driven by authored GLTF clips   | anything not in a clip                 |
| GSAP              | scalar timelines with phase choreography | writing `Object3D` transforms directly |
| Springs / damping | every continuous transform               | discrete sequences                     |
| React Spring      | DOM/HUD transitions only                 | anything inside the canvas             |

GSAP timelines are created **paused** and advanced by the frame orchestrator (ADR-8). GSAP's own
ticker is never used: two independent RAF loops would race, and tween updates would land at
unpredictable points relative to the render.

# `components/`

Domain-agnostic presentational primitives.

|                 |                               |
| --------------- | ----------------------------- |
| **May import**  | `types/`, `config/`, `utils/` |
| **Imported by** | `ui/`, `scene/`               |

## Contents

`Panel`, `Readout`, `StatusDot`, `ErrorBoundary`.

## Rules

**Props only.** No store access, no domain knowledge, no Three.js. A component here must be
usable by the HUD, the diagnostics panel and the capability gate without any of them inheriting
the others' concerns.

If a component needs to know what a _gesture_ or a _door_ is, it belongs in `ui/`.

## Why separate from `ui/`

`ui/` is about composition — which panels exist and what they show. `components/` is about
markup and styling. Splitting them keeps `ui/` readable as a description of the interface rather
than a pile of `div`s.

## Error boundaries

`ErrorBoundary` takes a `name` so its fallback can say _what_ failed. The canvas and the overlay
are wrapped separately: a crash rendering HUD text must not take down the scene, and a scene
failure must not remove the diagnostics that would explain it.

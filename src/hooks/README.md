# `hooks/`

The React ↔ store ↔ systems bridge.

|                 |                                |
| --------------- | ------------------------------ |
| **May import**  | everything except `scene/`     |
| **Imported by** | `ui/`, `scene/`, the app shell |

## Purpose

The **only** sanctioned place where React subscribes to the store or reaches a system. Keeping
that in one folder means the set of points where the declarative world touches the imperative
one is enumerable rather than scattered.

## Contents

| Module         | Purpose                                                                 |
| -------------- | ----------------------------------------------------------------------- |
| `services.tsx` | `ServicesProvider` and `useServices` — the DI container's React binding |

## Why this folder exports a component

`services.tsx` exports both a provider and its accessor hook, so `hooks/` is exempt from
`react-refresh/only-export-components`. Splitting a context from its accessor produces worse
code purely to satisfy a tooling constraint.

## Lifetime note

The provider holds the container in a `useRef`, not `useState(createAppServices)`. React
deliberately double-invokes state initializers in StrictMode, which would construct two
containers and leak the discarded one. In Milestone 4 that leak is harmless; from Milestone 6
the container owns a worker and a camera stream, and establishing the wrong pattern now is
exactly how that becomes a bug later.

# `state/`

Cold, semantic application state. Zustand.

|                 |                     |
| --------------- | ------------------- |
| **May import**  | `types/`, `config/` |
| **Imported by** | every layer above   |

## The cold-state rule (ADR-3)

**Only discrete, semantic state belongs here.** Continuous numeric state — landmark positions,
door angles in radians, wheel angular velocity, materialization progress — lives in
pre-allocated structs owned by its system and is never reachable from a React component.

| Concept  | Cold (here)                 | Hot (system-owned)          |
| -------- | --------------------------- | --------------------------- |
| Doors    | `'open' \| 'closed' \| …`   | `angleRad`, `velocity`      |
| Wheels   | `spinning: boolean`         | `angularVelocity`           |
| Engine   | `running: boolean`          | `intensity`                 |
| Tracking | `'tracking' \| 'lost' \| …` | landmark arrays, palm frame |

A door's _state_ changes a handful of times per session and drives HUD text. A door's _angle_
changes 60 times a second and drives a quaternion. Both are real; they live where their access
pattern belongs.

The one sanctioned exception is `diagnostics.slice.ts`, whose numbers exist purely for display
and are written by the orchestrator's throttled flush at 10 Hz (FR-HUD-4).

## Layout

- `state.types.ts` — every slice interface, `AppState`, `SliceCreator`. Interfaces live here
  rather than beside their creators so `store.ts` and the slices cannot form an import cycle.
- `slices/*.slice.ts` — creators only. Slices never import one another; cross-slice reactions
  are explicit subscriptions registered at startup.
- `store.ts` — composition, `subscribeWithSelector` middleware.
- `faults.ts` — the fault registry's non-React API.

## Why it is a sink

`state/` imports only `types/` and `config/` and calls nothing. Any layer may read it without
creating a cycle — which is why the fault registry lives here rather than in an injected
service: `perception/` and `models/` sit below `systems/` and could not otherwise reach one.

## Access patterns

| Pattern   | Used by                          | Mechanism                             |
| --------- | -------------------------------- | ------------------------------------- |
| Reactive  | React components                 | `useAppStore(selector)`               |
| Transient | systems reacting to cold changes | `useAppStore.subscribe(selector, cb)` |
| Snapshot  | systems inside the frame loop    | `useAppStore.getState()`              |

Frame-loop code always uses **snapshot**. Subscribing per frame would be both pointless and
expensive.

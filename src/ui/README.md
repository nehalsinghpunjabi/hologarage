# `ui/`

The DOM overlay: HUD, capability gate, diagnostics.

|                 |                                                                  |
| --------------- | ---------------------------------------------------------------- |
| **May import**  | `types/`, `config/`, `utils/`, `state/`, `hooks/`, `components/` |
| **Imported by** | the app shell                                                    |

## Contents

| Module                                               | Milestone |
| ---------------------------------------------------- | --------- |
| `CapabilityGate` — the application's only fatal path | 4         |
| `BootStatus` — live subsystem status                 | 4         |
| `FaultList` — the fault registry rendered            | 4         |
| HUD panel, gesture cheat sheet, controls             | 14        |

## Rules

**Never touches Three.js.** The HUD is DOM-overlaid rather than rendered in 3D (FR-HUD-3): text
stays crisp at any resolution and costs no GPU time.

Updates are throttled to ~10 Hz (FR-HUD-4). React must not re-render sixty times a second for a
frame counter — the orchestrator writes telemetry to the store on a throttle, and components
read it reactively.

## Design language

Thin strokes, monospace numerics with tabular figures, a single blue accent, generous negative
space (FR-HUD-6). Warm accent colour is reserved exclusively for engine-on lighting so engine
state is legible at a glance.

Colour is never the only signal: `StatusDot` always renders a text label alongside its colour.

## Messages

Every fault names its specific cause. "Another application is using the camera" is actionable;
"camera error" is not.

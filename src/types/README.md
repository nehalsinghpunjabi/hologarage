# `types/`

Shared type declarations. **No runtime code** — every file here erases completely at build time.

|                 |                             |
| --------------- | --------------------------- |
| **May import**  | other `types/` modules only |
| **Imported by** | everything                  |

## Belongs here

Contracts crossing a layer boundary: `HandFrame`, `Intent`, `Fault`, `CapabilityReport`,
`QualityTier`, domain identifiers such as `PartId` and `GestureId`.

## Does not belong here

Constants (use `config/`), functions, classes, `enum` — banned project-wide by
`erasableSyntaxOnly` — and anything importing a runtime dependency.

## Why it is a sink

`types/` imports nothing, so it cannot participate in an import cycle. That is what lets
`state/` reference `CapabilityReport` without importing `utils/capabilities.ts`, which would
otherwise force a dependency that the layer graph forbids.

`VehicleRig` is deliberately absent until Milestone 8: it is a structure of `Object3D`
references, and defining it earlier would mean importing Three.js into a milestone that has no
renderer.

# `models/`

Vehicle asset loading, part discovery, contract validation, rig construction.

|                 |                                                        |
| --------------- | ------------------------------------------------------ |
| **May import**  | `types/`, `config/`, `utils/`, `state/`, `animations/` |
| **Imported by** | `systems/`, `hooks/`, `scene/`                         |

**Status:** implemented in Milestone 8. Empty until then.

## Belongs here

`VehicleLoader` (GLTF + Draco + Meshopt + KTX2), `PartResolver`, `ContractValidator`,
`NormalizationPass`, `PivotBuilder`, `MaterialPatcher`, and the `VehicleRig` type.

## Does not belong here

Animation. This layer produces a rig; `systems/` animates it. Loading and behaviour change for
entirely different reasons and at entirely different times.

## The asset contract (G-4)

HoloGarage ships **no vehicle model**. Koenigsegg vehicle designs and commercial 3D assets of
them are protected, and none will be fabricated, generated, or bundled — including as a
development stand-in.

The loader is therefore written against a contract (spec §9): any conforming GLTF dropped into
the asset folder works with zero code change. Missing optional parts disable only their
dependent feature, are reported in the validation summary, and never throw.

If no model is present the loader fails with a **named diagnostic** and the rest of the
application continues to run (FR-ERR-3).

Expected source: `C:\Scripts\Koeniggsegg`, copied into the public asset directory at setup.

## Normalization

Authored scale and orientation are irrelevant. The longest bounding-box axis is scaled to
0.35 m (FR-SPC-6) and orientation corrected by configuration, so a model authored in
centimetres and one authored in metres both land at identical on-screen size.

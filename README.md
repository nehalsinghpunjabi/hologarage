# HoloGarage

A hand-tracked holographic garage. A realistic vehicle is summoned above your open palm and
manipulated entirely by gesture — no keyboard, no mouse, no controller.

Browser only. No backend. Everything runs on your device.

**Status:** Milestones 1–14 complete. The environment, hand tracking, gesture recognition,
vehicle pipeline, materialization, selection and the interaction controllers are all in place.
Milestone 15 (optimization measurement) and 16 (documentation review) remain, and several
features are gated by the supplied asset — see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

---

## Requirements

|          |                                                                                          |
| -------- | ---------------------------------------------------------------------------------------- |
| Browser  | Chrome or Edge 120+ (Chromium). Firefox and Safari fail gracefully but are not supported |
| Graphics | WebGL 2 with hardware acceleration                                                       |
| Runtime  | WebAssembly with SIMD                                                                    |
| Hardware | A webcam, and a GPU capable of 60 FPS at 1080p with post-processing                      |
| Node     | 20.19+ for development                                                                   |

The app checks all of these at startup and names the specific missing feature rather than
failing generically.

## Setup

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5173. `localhost` is a secure context, which the camera API
requires — serving over plain `http://` on any other host will not work.

## Scripts

| Script              | Purpose                                                                       |
| ------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`       | Development server                                                            |
| `npm run build`     | Type-check, then production build with bundle-budget enforcement              |
| `npm run typecheck` | Strict TypeScript, app and build tooling                                      |
| `npm run lint`      | ESLint, zero-warning policy, including architectural boundary rules           |
| `npm run test`      | Unit tests (Vitest)                                                           |
| `npm run perf`      | Production build with instrumentation retained plus a treemap at `stats.html` |
| `npm run verify`    | Everything above, in order. This is the milestone gate                        |

## Privacy

Camera frames are processed in the page and never leave it. There is no backend, no analytics,
no telemetry, and no third-party network request at runtime. Landmark data is computed locally
and discarded frame by frame.

## The vehicle model

The project's official asset is a supplied Koenigsegg Agera RS, adapted offline by
`node build/adaptVehicle.mjs` and served from `public/models/agera.glb`. The adapter is a pure
JSON transform — geometry, UVs and textures pass through byte-for-byte. See
[ASSET_VALIDATION.md](ASSET_VALIDATION.md).

Nothing in the code is specific to that car. The loader is written against a contract, so any
conforming GLTF works with no code change:

- `.glb` or `.gltf`, optionally Draco- or Meshopt-compressed
- PBR metallic-roughness materials
- glTF-standard orientation (Y-up, -Z forward); non-conforming models are corrected by config
- Any authored scale — the model is normalized so its longest axis measures 0.35 m

Parts are matched by configurable name patterns. Only the body is required; every other part
(doors, wheels, calipers, lights, steering wheel, exhaust) is optional, and its absence disables
just the feature that needs it, reported in the validation summary rather than thrown.

Parts the asset does not provide disable exactly their own feature and report why. The supplied
Agera merges its doors, steering wheel and exhaust into larger meshes, so those features are off —
an asset limitation, not a software one.

## Documentation

| Document                                       | Contents                                                             |
| ---------------------------------------------- | -------------------------------------------------------------------- |
| [PROJECT_SPEC.md](PROJECT_SPEC.md)             | What the product does and why — 126 traceable requirements           |
| [ARCHITECTURE.md](ARCHITECTURE.md)             | Module boundaries, data flow, and 10 architecture decision records   |
| [PERFORMANCE_BUDGET.md](PERFORMANCE_BUDGET.md) | 18 measurable budgets with thresholds and optimization strategies    |
| [TASKS.md](TASKS.md)                           | The implementation plan — 134 tasks across 13 milestones             |
| [CHANGELOG.md](CHANGELOG.md)                   | Milestone history                                                    |
| [GESTURES.md](GESTURES.md)                     | The gesture vocabulary and how to add one                            |
| [ASSET_VALIDATION.md](ASSET_VALIDATION.md)     | Vehicle asset inspection, adaptation and blockers                    |
| [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)   | What does not work, and whether the cause is asset, hardware or code |

Per-folder `README.md` files under `src/` state each layer's boundary rule and what belongs in
it.

## Architecture in one paragraph

HoloGarage has two clocks (30 Hz hand inference, 60 Hz rendering) and two programming models
(React's declarative re-render cycle, Three.js's imperative mutation). Everything follows from
keeping those separated: runtime data is classified **hot** (continuous, pre-allocated,
system-owned, never in React) or **cold** (discrete, semantic, in Zustand, ≤ 10 Hz). Between
gesture recognition and vehicle behaviour sits an **intent layer**, so recognizers never learn
what a door is and systems never learn what MediaPipe is. Layers form a strict DAG enforced by
lint rather than convention — an illegal import fails the build.

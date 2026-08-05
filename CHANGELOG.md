# Changelog

Milestone history. Each entry records what was built, what was decided, and any budget warnings
raised or resolved (PERFORMANCE_BUDGET.md §16.2).

---

## Milestones 8–14 — Vehicle pipeline through UI

**Delivered:** the runtime vehicle pipeline, hologram materialization, selection, the three
interaction controllers, and the HUD. Door functionality is built and gates itself off, because
the asset provides no door geometry.

### Milestone 8 — Vehicle loading

- `models/VehicleLoader.ts` — fetch → resolve → audit → validate → normalize → proxies → patch → rig.
- `models/PartResolver.ts` — ordered name patterns, each node claimed once, ancestors excluded so
  a wheel group and its 136 fragments cannot both register.
- `models/ContractValidator.ts` — reports rather than throws; degradation messages name the
  **asset** as the cause, because that is where the limitation lives.
- `models/NormalizationPass.ts` — longest axis to 0.35 m, model seated on its origin so "0.175 m
  above the palm" measures from the ground plane rather than the geometric centre.
- `models/materialUtils.ts` — shared, narrowing traversal of Three.js material and texture graphs.
- Selection proxies: one padded box per part, so raycasting never touches 175,000 triangles (B-5).
- `config/vehicle.config.ts` — the whole asset contract as data.

### Milestone 9 — Hologram materialization

- `models/MaterialPatcher.ts` — `onBeforeCompile` injection (ADR-10). Fresnel rim, world-space
  scanlines, dissolve sweep, per-part highlight, engine emissive, all over the standard PBR result.
  Carries an explicit AV-3 check: if an upstream chunk name changes the injection silently
  no-ops, so a failed patch now logs instead of quietly rendering plain PBR.
- **Dissolve by `discard`, not alpha** — transparency across 660 meshes would mean sorting, lost
  depth writes and multiplied overdraw. A hard threshold gives the same read with every surface
  opaque.
- `animations/spawnTimeline.ts` — GSAP timeline created paused and advanced by the orchestrator
  (ADR-8), so there is exactly one clock.
- `animations/damp.ts` — frame-rate-independent damping and critically-damped springs.
- `systems/HologramAnchorSystem.ts` — palm-frame anchor, idle float, tracking-loss grace.
- **`config/spatial.config.ts` gained the interaction plane.** World landmarks are hand-centred,
  so they can say how big a hand is but never where it is on screen; screen position comes from
  projecting normalized image landmarks. Flagged for hardware calibration.

### Milestone 10 — Selection

- `systems/SelectionSystem.ts` — fingertip ray (PIP → TIP), 30 Hz cast against proxies, hover
  glow, dwell-to-select, sustained-empty-to-clear, and selection that persists after pointing
  stops so point-then-pinch works as two acts (FR-SEL-6).

### Milestones 11–13 — Controllers

- `systems/DoorController.ts` — critically-damped springs, 72° limit, settle-to-nearer-limit.
  **Inert on this asset**: `available` is false, so it costs one branch per frame.
- `systems/EngineController.ts` — one intensity value drives every emissive through the shared
  uniform (ADR-7); staged windows give four apparent stages from one number; idle vibration sums
  two incommensurate frequencies so it reads as an engine rather than a flicker.
- `systems/WheelController.ts` — integrated velocity with exponential friction, so a hard spin
  coasts visibly longer than a gentle one. Gated on the engine (FR-WHL-1). Calipers stay put.
- `systems/IntentDispatcher.ts` — the far side of the seam; intents for absent features are
  dropped rather than throwing.

### Milestone 14 — UI

- `ui/Hud.tsx` — FPS, frame time, tracking, gesture, selection, vehicle, engine.
- `ui/GestureCheatSheet.tsx` — always visible, highlights the live gesture, and **dims
  unavailable gestures with a reason** rather than hiding them, so the vocabulary stays
  consistent between models and the user learns the limitation is the car.
- `systems/vehicleMetrics.ts` — the whole vehicle subsystem in the developer overlay, registered
  through ADR-14's registry with no edit to `DevOverlay.tsx`.

### Asset limitations, not software limitations

Doors, steering wheel and exhaust are unavailable because the supplied model merges them into
larger meshes. Every affected feature disables itself through `ContractValidator` and reports
why. Dropping in a model with those parts enables them with no code change.

### Verification

`typecheck`, `lint`, `format:check`, **148 tests** and `build` all pass. Entry chunk 394.2 KiB
gzipped (up from 346.9 — GSAP and `GLTFLoader`), still under the 450 KiB warning.

---

## Milestone 8 (part 1) — Vehicle asset validation and adaptation

**Delivered:** the supplied Koenigsegg Agera RS accepted as the official vehicle asset, inspected,
automatically adapted for wheels/calipers/body, and verified byte-exact. Full report in
`ASSET_VALIDATION.md`.

### Asset

175,040 triangles, 146,742 vertices, 660 meshes, 19 materials, 12 textures, **no animations**.
Sketchfab export from `Final_Full.fbx`; leaf nodes carry Maya `polySurfaceN` names. Grouped by
**material, not by part**, so automatic adaptation could not rely on naming.

### Added

- `build/adaptVehicle.mjs` — offline adapter. Clusters mesh nodes into plan-view quadrants and
  bakes correct pivots. Runs offline because clustering 1,333 nodes at load time would exceed
  B-8's 3 s budget and repeat identical work on every page load.
- `public/models/agera.glb` — the adapted production asset.
- `ASSET_VALIDATION.md` — full inspection, connectivity analysis, contract coverage, blocker.

### Automatically adapted

| Group                                             | Nodes       | Result                                |
| ------------------------------------------------- | ----------- | ------------------------------------- |
| `wheelFrontLeft/Right`, `wheelRearLeft/Right`     | 136 each    | exact 136/136/136/136 split           |
| `caliperFrontLeft/Right`, `caliperRearLeft/Right` | 23/23/26/26 | rear pair carries the parking caliper |
| `body`, `bodyPaint`, `lights`                     | —           | renamed for the resolver              |

Perfect symmetry from an unsupervised spatial split is strong evidence the clustering is correct.

### Verification — the adaptation cannot have degraded quality

Triangles, vertices, mesh nodes, materials and images all unchanged; **world bounds identical to
8 decimal places**; **binary chunk byte-identical**. It is a pure JSON transform, so geometry,
UVs, normals, tangents, vertex colours, materials and textures pass through untouched.

One defect caught by that bounds check: an earlier revision baked world matrices directly, which
applied `RootNode`'s ancestor chain twice and lifted the wheels 0.4 mm. Now baked relative to the
attach target via an affine inverse.

### Blocker — doors, steering wheel, exhaust

Not a topology problem: the geometry separates cleanly (256 shells in the door region, **zero
straddling** its boundary). It is a **labelling** problem — a door is a multi-material assembly
spread across paint, carbon, glass and interior meshes, and any box capturing all of it also
captures the sill, B-pillar and seat. The Agera's dihedral synchro-helix door also needs authored
motion, which a derived hinge cannot reproduce and the asset has no clips for.

Estimated 5–8 hours of Blender work; re-running the adapter afterwards re-applies the wheel and
caliper clustering. See `ASSET_VALIDATION.md` §5.

### Verification

`typecheck`, `lint`, `format:check`, 138 tests and `build` all pass. Entry chunk 346.9 KiB gzipped.

---

## Milestone 7 — Gesture system

**Delivered:** eight recognizers with a calibrated synthetic fixture library, arbitration and
temporal gating, a genuinely pooled intent queue, the pipeline wired into the frame loop, and a
benchmark suite. 138 tests.

### Audit of inherited work

Milestones 6 and 7 were continued by another engineer. An audit confirmed the **architecture was
preserved**: no layer-boundary violations, no bypassed abstractions, no removed instrumentation,
ADR-2/3/4/5/12 all intact, and the M6 changelog honestly recorded camera checks as blocked by the
test surface rather than passed. `SampleBuffer` and `OneEuroFilter` in particular are sound.

The defects below were implementation-level, inside correctly-placed modules.

### Fixed

- **`thumbsUp` could never fire (FR-GST-8).** It was defined as `min(verticality, fistScore)`, so
  `fist` scored greater-or-equal on **every** possible input and won arbitration — measured 0.906
  vs 0.854 on a canonical thumbs-up. Performing "start engine" fired `CLOSE_ALL_DOORS` instead.
  `fist` now requires a folded thumb, making the pair mutually exclusive by construction.
- **Discrete gestures re-fired while held.** No edge latch, so a held peace sign fired 10 times in
  6.4 s, repeatedly re-opening a door. Now armed once per entry (FR-REC-7).
- **`activeMagnitude` reported the wrong recognizer** — the shared scratch was read after the
  scoring loop, so pinch strength returned the wrist-roll angle. Now looked up by winner id.
- **Cooldowns were global**, so one gesture's cooldown delayed a different one. Now per gesture.
- **Cooldowns started engaged.** `lastFiredAt` initialized to 0 meant the first gesture of a
  session was suppressed for its whole cooldown — 1.5 s for open palm. Now negative infinity.
- **Hysteresis dropped valid gestures.** Thresholds were applied to the winner rather than the
  incumbent, so an active gesture still above its release threshold was cleared when a rival edged
  ahead. Now the incumbent holds unless beaten outright.
- **The intent pool was decorative** — warmed but never acquired from, while the resolver
  allocated a literal per push. `allocated` was permanently flat, so an allocation test would have
  passed vacuously. Replaced with per-type pools behind typed emit methods (ADR-16).
- **Intents emitted every frame forever.** The resolver read the sticky `lastDiscrete` with no
  edge detection, so one open palm produced a `SPAWN_VEHICLE` sixty times a second.
- **`wristRoll` discarded sign and angle**, returning `Math.abs(palm.right.y)` — left and right
  rotation were indistinguishable. Now a signed angle in radians (ADR-15).
- **`thumbsUp` mixed units**, dividing normalized image coordinates by a metric palm span. Now
  normalized by its own vector length.
- **Perception wrote to Zustand 3× per frame at 60 Hz**, defeating the 10 Hz telemetry throttle.
  Hot values now flow through `TrackingSignals`; cold values are written only on change.
- **The gesture layer was not wired into anything** — never imported outside its own files.
- **MediaPipe was in the entry chunk.** Now dynamically imported; entry 391.1 → 346.9 KiB gzipped.
- **`format:check` was missing from `npm run verify`** (a Milestone 4 omission), which is how 23
  files entered the repository violating the configured Prettier style. Added; all files formatted.

### Found while testing, not by inspection

- `fist` used the **mean** finger curl, so a pointing hand (three of four curled) averaged 0.75,
  cleared the threshold and fired alongside `point`. Conjunctions now use `min` throughout.
- `pinch` scored a full 1.0 on a thumbs-up, because a curled index tip sits near an extended
  thumb tip — and being level-driven it suppressed the discrete gesture entirely. Pinch now
  requires the index to be extended.

### Added

- `gestures/fixtures.ts` — pose-parameter fixture generator with noise, occlusion, mirroring,
  blending and pinch control. Calibrated against the recognizer config and verified by
  `fixtures.test.ts`, so fixtures cannot silently encode arithmetic errors.
- `gestures/GestureSystem.ts`, `intent/IntentSystem.ts` — the pipeline as frame-loop stages.
- `perception/TrackingSignals.ts` — the hot/cold boundary for tracking values.
- `systems/gestureMetrics.ts` — gesture, tracking and intent metrics in the developer overlay,
  registered through ADR-14's registry without touching `DevOverlay.tsx`.
- `systems/pipeline.bench.ts` + `vitest.bench.config.ts` — `npm run bench`.

### Verification

| Check                  | Result                         |
| ---------------------- | ------------------------------ |
| `npm run typecheck`    | Pass — 0 errors                |
| `npm run lint`         | Pass — 0 errors, 0 warnings    |
| `npm run format:check` | Pass                           |
| `npm run test`         | Pass — 138/138 across 13 files |
| `npm run build`        | Pass                           |

### Benchmarks

Intel Iris Xe class machine, Node 24, `npm run bench`. B-5 allows 2.0 ms per frame for the whole
main-thread input pipeline.

| Benchmark                                 | Mean          | p99       |
| ----------------------------------------- | ------------- | --------- |
| **Whole pipeline, two hands, end to end** | **0.0066 ms** | 0.0127 ms |
| All eight recognizers, one hand           | 0.0028 ms     | 0.0050 ms |
| All eight recognizers, two hands          | 0.0052 ms     | 0.0099 ms |
| Evaluator, one hand                       | 0.0033 ms     | 0.0072 ms |
| Evaluator, two hands                      | 0.0066 ms     | 0.0130 ms |
| One Euro filter, 63 components            | 0.0008 ms     | 0.0016 ms |
| One Euro filter, 126 components           | 0.0015 ms     | 0.0029 ms |
| Intent emit + drain, five mixed           | 0.0003 ms     | 0.0005 ms |

The full pipeline uses **0.33% of the B-5 budget**. Recognizer cost is dominated by landmark
arithmetic, which is identical for fixture and recorded data, so these figures transfer; only
threshold tuning needs real hands.

### Budgets

| Budget                    | Measured  | Status                                                  |
| ------------------------- | --------- | ------------------------------------------------------- |
| B-5 main-thread input     | 0.0066 ms | ok — 2.0 ms target                                      |
| B-14 per-frame allocation | 0 objects | ok — asserted by pool identity and counters             |
| B-18 entry chunk (gzip)   | 346.9 KiB | ok — over the 300 KiB target, under the 450 KiB warning |

B-18 remains over target and under warning, unchanged in character from Milestone 5: three.js,
React and postprocessing are an irreducible floor for this application class.

### Hardware blockers — unchanged

Threshold tuning against recorded MediaPipe landmarks, the world-landmark z-axis sign convention,
camera permission and disconnect paths, worker-vs-fallback selection, B-4 inference timing, and a
live allocation trace all still require a webcam-capable Chromium session. See `GESTURES.md`.

---

## Milestone 6 — MediaPipe integration validation

**Delivered:** local MediaPipe Tasks Vision assets, camera lifecycle ownership, worker-first source selection with a main-thread fallback, packed landmark transport, temporal reconstruction, palm-span/palm-basis data, and tracking lifecycle wiring.

### Browser validation — 2026-08-02

Validation ran against `http://localhost:5173` in the available Chromium surface. The garage and developer overlay rendered, but that surface provided neither a camera device nor a permission prompt. Camera-dependent cases are therefore recorded as **blocked by the test surface**, not passed.

| Check                                                 | Observation                                                                                                                                                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Camera initialization / denial / disconnect-reconnect | Blocked: no permission prompt or camera device was exposed. Code paths are covered by explicit DOMException mapping and retry wiring.                                                             |
| Worker selection / main-thread fallback               | Blocked live. Capability UI lists Workers, OffscreenCanvas, and MediaStreamTrackProcessor as optional; source selection remains unobservable without a camera stream.                             |
| Hand Landmarker initialization                        | Blocked live. Local assets are present at `/mediapipe`; no runtime third-party endpoint is configured.                                                                                            |
| One Euro filter stability                             | Passed by deterministic unit tests: step convergence and noisy-static damping.                                                                                                                    |
| Palm basis / world-landmark consistency               | Structural validation only: fixed packed buffers reconstruct at render cadence and palm span uses index-MCP to pinky-MCP world distance. Requires a real webcam pass for ±5% metric verification. |
| Tracking loss and recovery                            | Blocked live; implementation retains the latest sample through the configured 500 ms grace period.                                                                                                |
| Fault reporting                                       | Passed structurally: camera and tracking sources report typed faults; no tracking fault was raised in the no-camera browser surface.                                                              |
| Developer Overlay                                     | Passed: render, quality, and budget providers rendered. Tracking metrics await an active sample stream.                                                                                           |
| Allocation during tracking                            | Blocked: allocation profiling needs a live stream. Worker transport requires a follow-up browser allocation profile to verify its recycle path.                                                   |
| Inference latency / input frame time                  | Blocked: no inference samples were produced.                                                                                                                                                      |

### Measurements

1920×1080 drawing buffer, balanced tier: 32 draw calls, 33 triangles, 4,000 points, 34 textures. GPU timer reported **54.69 ms**, exceeding B-2's 12 ms failure threshold. This is recorded, not optimized, because the validation surface's GPU timing is not representative and the requested scope explicitly defers optimization. Frame percentiles remained zero in this surface, so no B-1 conclusion is made.

### Follow-up required

Before the Milestone 6 performance gate can be accepted as measured, run the same checklist in Chrome/Edge with a physical webcam: permission allow/deny, unplug/reconnect, worker and forced fallback paths, 60 s allocation trace, B-4 inference timing, B-5 main-thread input timing, and metric palm-span repeatability.

The final pre-M7 validation environment remained unavailable for this checklist: no webcam, permission-capable Chromium session, or visible hardware-backed camera surface was provided. These remain outstanding validation items; they do not block Milestone 7 implementation by conditional approval.

---

## Milestone 5 — Three.js environment + developer overlay

**Delivered:** a live, drifting garage rendering at 32 draw calls, with the frame orchestrator,
quality controller, context-loss recovery and an extensible diagnostics overlay.

### Added

- **Developer overlay** — `ui/DevOverlay.tsx` with `utils/metrics.ts` registry. Reports FPS,
  frame p50/p90/p99, spikes, draw calls, triangles, points, textures, GPU time, tier, render
  resolution, pixel ratio, active post effects, shadow/reflection/bloom settings, particle count
  and per-budget status. Development only; absent from production bundles (verified).
- `systems/FrameOrchestrator.ts` — the single frame owner (ADR-4) with `FRAME_ORDER`, delta
  clamping, per-stage instrumentation and per-system fault isolation.
- `systems/QualityController.ts` — asymmetric hysteresis, minimum change interval, sticky floor.
- `systems/RenderStatsSystem.ts` — whole-frame draw statistics with `info.autoReset` disabled.
- `systems/CameraDriftSystem.ts`, `systems/TelemetrySystem.ts`, `systems/EnvironmentClock.ts`.
- `utils/gpuTimer.ts` — `EXT_disjoint_timer_query_webgl2` with query ring and disjoint handling.
- `scene/` — `SceneRoot`, `FrameDriver`, `CameraRig`, `StudioEnvironment`, `GarageFloor`,
  `AmbientParticles`, `Effects`, `SceneDiagnostics`, `ContextLossGuard`.
- Per-package bundle breakdown in the build plugin, used under `--mode analyze`.
- 22 new unit tests (49 total).

### Fixed — both found by running the application

- **WASM SIMD probe was invalid on every browser.** The module body ended
  `i32.const 0; i8x16.splat; drop; end` against a declared `v128` return, so the stack was empty
  at `end` and `WebAssembly.validate` rejected it regardless of SIMD support. The capability gate
  therefore blocked HoloGarage on **all** hardware. Corrected by removing the `drop`; verified
  against a non-SIMD control module of the same shape.
- **Frame time measured the wrong span.** See ADR-13 — the probe bracketed the orchestrator
  only, excluding the composer render, and reported 0.20 ms frames / 5000 FPS.
- **Developer overlay shipped in the production bundle.** Gating on `APP_CONFIG.showDevOverlay`
  was not constant-folded by the minifier. Now gated on the `__DEV__` define first; confirmed by
  string-searching `dist/`.

### Decisions

- **ADR-13** — frame time is the interval between frame starts.
- **ADR-14** — metric registry rather than an overlay that reads subsystems.
- `environment` added to `FRAME_ORDER` for the shared time clock.
- **Fog is exponential, not raymarched** — deliberate trade against B-2 (see `scene/README.md`).
- **Leva (T-5.12) deferred to Milestone 7**, where gesture tuning actually needs it.

### Verification

| Check                        | Result                                                                     |
| ---------------------------- | -------------------------------------------------------------------------- |
| `npm run typecheck`          | Pass — 0 errors                                                            |
| `npm run lint`               | Pass — 0 errors, 0 warnings                                                |
| `npm run test`               | Pass — 49/49                                                               |
| `npm run build`              | Pass                                                                       |
| AV-2 (composer owns render)  | **Verified** — 32 draw calls with orchestrator at 0, composer at 1         |
| FR-ERR-4 context loss        | **Verified** — fault raised on loss, cleared on restore, rendering resumed |
| Dev overlay excluded in prod | **Verified** — markers absent from `dist/`                                 |

### Measurements

Intel Iris Xe (ANGLE D3D11), 1280×720 CSS, balanced tier.

| Metric                    | Measured               | Budget              | Status                     |
| ------------------------- | ---------------------- | ------------------- | -------------------------- |
| Draw calls                | 32                     | B-9 ≤ 120           | ok                         |
| Triangles                 | 33                     | B-10 ≤ 1.0M         | ok                         |
| Points                    | 4,000                  | —                   | 2,000 motes × 2 passes     |
| Textures                  | 33                     | —                   | count only                 |
| Main-thread CPU per frame | p50 3.6 ms, p90 5.4 ms | —                   | includes render submission |
| Entry bundle (gzip)       | 339.8 KiB              | B-18 ≤ 700 KiB fail | ok, over 300 KiB target    |

**FPS was not measured.** The available browser surface does not composite, so rAF never runs;
frames were driven synthetically via R3F's `advance()`. Frame-interval and GPU-time readings
under that harness are artifacts of the driver, not of the application. Structural counts (draw
calls, triangles, points, textures) are deterministic and unaffected.

### Budgets

B-18 entry is **339.8 KiB gzipped — over the 300 KiB target, under the 450 KiB warning**, so it
does not raise a warning. The dependency breakdown (minified, pre-gzip): three 1167 KiB,
react-dom 449, @react-three/fiber 229, postprocessing 125, application 64, three-stdlib 55,
drei 40, @monogrid/gainmap-js 29. The M3 target was set before measurement and is optimistic for
a React + Three + postprocessing application. One real reduction is available — replacing drei's
`Environment` with a direct PMREM bake would drop the gainmap HDR loaders (~35 KiB minified) that
this project never uses, since it loads no HDRI. Deferred to M15 as a measured trade rather than
taken speculatively now.

---

## Milestone 4 — Project setup

**Delivered:** a compiling, lint-clean foundation with architectural boundaries and performance
instrumentation already enforced.

### Added

- Vite 8 + React 19 + TypeScript 5.9 scaffold.
- Strict TypeScript: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature`,
  `verbatimModuleSyntax`, `erasableSyntaxOnly`.
- ESLint 10 flat config with type-aware rules, Prettier, zero-warning policy.
- **Layer-graph enforcement** — `import-x/no-restricted-paths` zones generated from the
  ARCHITECTURE §3.2 dependency DAG, plus `import-x/no-cycle`. Both verified by deliberate
  violation.
- Folder skeleton with a per-folder `README.md` stating each layer's boundary rule.
- `types/` — domain contracts, no runtime code.
- `config/` — every tunable constant, including all 18 performance budgets.
- `state/` — nine Zustand slices with `subscribeWithSelector`, cold-state-only.
- `utils/perf.ts` — `PerfProbe`: pre-allocated ring buffers, 1 Hz percentile recompute, 16 named
  stage brackets, no-op implementation for production.
- `utils/disposal.ts` — LIFO `DisposalRegistry` with nested scopes and error isolation.
- `utils/pool.ts` — `ObjectPool` with allocation tracking.
- `utils/vec3.ts` — out-parameter vector maths, zero allocation.
- `utils/capabilities.ts` — platform probe including WASM SIMD and software-renderer detection.
- `systems/services.ts` — the composition root and DI container.
- `hooks/services.tsx` — `ServicesProvider` / `useServices`.
- `ui/` — `CapabilityGate`, `BootStatus`, `FaultList`.
- `components/` — `Panel`, `Readout`, `StatusDot`, `ErrorBoundary`.
- Fault registry with the typed severity model, wired into the diagnostics slice.
- `build/bundleBudget.ts` — B-18 enforced at build time; a breach fails the build.
- 27 unit tests across disposal, pooling, vector maths and the perf probe.

### Decisions

- **OD-1 resolved:** no fabricated or placeholder vehicle geometry, and no development proxy.
  Task T-8.10 is struck from the plan. The loader will fail with named diagnostics while the
  rest of the application continues to run.
- **OD-2 resolved:** MediaPipe runtime and `hand_landmarker.task` will be vendored locally in
  Milestone 6. No runtime CDN dependency.
- **OD-3 resolved:** project root `C:\Scripts\hologarage`, vehicle assets `C:\Scripts\Koeniggsegg`.
- **ADR-11 added:** `config/` is a universal leaf importable by any layer, alongside `types/`.
- **ADR-12 added:** dependency injection by plain constructor arguments and one explicit
  container. No decorators, no reflection, no module singletons.
- **TypeScript pinned to the 5.x line.** TypeScript 7 (the native compiler) is `latest`, but
  `typescript-eslint` supports `<6.1.0` and TypeScript 6 is only at beta. Forcing 7 with
  `--legacy-peer-deps` would leave a type-aware linter running against an unsupported compiler,
  which would defeat the boundary enforcement that is the point of this milestone. Revisit when
  `typescript-eslint` supports the native compiler.
- **`eslint-plugin-import-x` in place of `eslint-plugin-import`**, which supports ESLint 9 at
  most. Same two rules, actively maintained, first-class flat-config support.

### Verification

| Check                    | Result                                                                    |
| ------------------------ | ------------------------------------------------------------------------- |
| `npm run typecheck`      | Pass — 0 errors, app and build tooling                                    |
| `npm run lint`           | Pass — 0 errors, 0 warnings                                               |
| `npm run test`           | Pass — 27/27                                                              |
| `npm run build`          | Pass                                                                      |
| Layer violation rejected | Verified (`state/` → `systems/`)                                          |
| Import cycle rejected    | Verified                                                                  |
| Bundle budget failure    | Verified — build exits non-zero at 1963.8 KiB against a 700 KiB threshold |

### Budgets

| Budget                  | Measured | Status              |
| ----------------------- | -------- | ------------------- |
| B-18 entry chunk (gzip) | 62.8 KiB | ok — target 300 KiB |

No warnings raised. Timing budgets (B-1 to B-5) are not yet measurable: there is no frame loop
until Milestone 5.

### Known deviations from plan

- `types/` does not yet define `HandFrame`'s consumers, `GestureScore` arbitration output, or
  `VehicleRig`. `VehicleRig` is deferred to Milestone 8 as documented; it requires Three.js
  types, which this milestone must not introduce.
- T-4.9's live verification ("probe reports frame percentiles on an empty canvas") is satisfied
  by unit tests only. There is no canvas until Milestone 5, where the probe is wired to the
  frame orchestrator in T-5.2.

---

## Milestone 3 — Task backlog

- `TASKS.md`: 134 milestone tasks plus 5 continuous tasks across 13 milestones, each with
  dependencies, satisfied requirements, and a specific verification observable.
- `PERFORMANCE_BUDGET.md` (inserted at request): 18 budgets with target / warning / failure
  thresholds, measurement methods, and ordered optimization strategies.
- Instrumentation scheduled into Milestone 4 rather than Milestone 15, so budgets act as a
  constraint during implementation rather than a report card after it.

## Milestone 2 — Architecture

- `ARCHITECTURE.md`: module boundaries, the layer DAG, runtime lifecycle, and 10 ADRs.
- Established the hot/cold path split, the intent seam, the single frame orchestrator, and the
  worker-based inference design.

## Milestone 1 — Specification

- `PROJECT_SPEC.md`: 126 traceable requirements.
- Resolved the metric spatial model — MediaPipe Tasks Vision `HandLandmarker` world landmarks
  in metres, palm span as the scale reference — which is what makes "15–20 cm above the palm" a
  literal statement rather than a figure of speech.

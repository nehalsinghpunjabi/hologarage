# Changelog

Milestone history. Each entry records what was built, what was decided, and any budget warnings
raised or resolved (PERFORMANCE_BUDGET.md §16.2).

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

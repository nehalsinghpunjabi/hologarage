# Changelog

Milestone history. Each entry records what was built, what was decided, and any budget warnings
raised or resolved (PERFORMANCE_BUDGET.md §16.2).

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

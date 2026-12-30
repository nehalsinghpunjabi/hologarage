# HoloGarage — Task Backlog

| Field      | Value                                                                      |
| ---------- | -------------------------------------------------------------------------- |
| Product    | HoloGarage                                                                 |
| Document   | TASKS.md (Milestone 3)                                                     |
| Status     | Draft — awaiting approval                                                  |
| Version    | 0.1.0                                                                      |
| Date       | 2026-07-29                                                                 |
| Depends on | `PROJECT_SPEC.md`, `ARCHITECTURE.md`, `PERFORMANCE_BUDGET.md` (all v0.1.0) |

> **Closed.** Kept as the original plan. Where it differs from what was built, [CHANGELOG.md](CHANGELOG.md)
> says why, and [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) lists tasks waived rather than done: audio
> (T-9.9, T-10.8, T-11.7), spawn particles (T-9.3, T-9.4), and per-part manipulation (T-10.7, T-13.2).

This is the implementation plan: milestones 4–16 decomposed into ordered, individually verifiable
tasks. Every task states what it depends on, which requirement it satisfies, and how it is verified.

---

## 1. Conventions

### 1.1 Task anatomy

| Column           | Meaning                                                                               |
| ---------------- | ------------------------------------------------------------------------------------- |
| **ID**           | `T-<milestone>.<n>`. Stable — never renumbered, even if a task is dropped             |
| **Task**         | The unit of work                                                                      |
| **Deps**         | Task IDs that must complete first. `—` means it can start when the milestone starts   |
| **Satisfies**    | Requirement or ADR it implements. `—` means infrastructure with no direct requirement |
| **Verification** | How completion is demonstrated. Not "it works" — a specific observable                |

### 1.2 Definition of done (every task)

A task is done when **all** of the following hold. This list is not restated per task.

1. `tsc --noEmit` passes under strict configuration, zero errors.
2. ESLint passes, zero warnings — including the import-boundary rules from ARCHITECTURE §3.2.
3. The verification column's observable has been demonstrated.
4. No allocation introduced into the hot path (ARCHITECTURE §13.2) — asserted for any task touching
   the frame loop.
5. No placeholder, stub, or fake implementation not explicitly approved.
6. Documentation affected by the change is updated in the same task, not deferred.

### 1.3 Milestone gate

A milestone is complete when every task passes, the exit criteria hold, **and** the budgets named in
its budget gate are within their failure thresholds (`PERFORMANCE_BUDGET.md` §16.2). A failure
either gets fixed or gets a written waiver in `KNOWN_LIMITATIONS.md`. Nothing passes silently.

### 1.4 Blocked markers

| Marker      | Meaning                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| 🔒 **OD-n** | Blocked on an open decision from the spec — needs your input before it can start                                    |
| ⚠️ **AV-n** | Carries an architectural assumption that this task validates. If invalidated, the ADR's documented fallback applies |

---

## 2. Open Decisions — all resolved 2026-07-29

| ID   | Decision                                                                                                                                                                                                                                                                                                                         | Status       |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| OD-1 | **No placeholder or fabricated vehicle geometry, and no development proxy.** The loader, validator, mesh discovery, animation interfaces and asset contract are built in full; with no compatible GLTF present the loader fails with clear diagnostics while the rest of the application continues to run. **T-8.10 is struck.** | **Resolved** |
| OD-2 | Vendor the MediaPipe Tasks Vision runtime locally — `hand_landmarker.task` and the required WASM assets. No runtime CDN dependency.                                                                                                                                                                                              | **Resolved** |
| OD-3 | Project root `C:\Scripts\hologarage`; vehicle assets `C:\Scripts\Koeniggsegg`.                                                                                                                                                                                                                                                   | **Resolved** |

### Consequence of OD-1 for Milestones 9–13

Milestones 9–13 build against `VehicleRig`, which is produced by the loader and is
model-agnostic by construction. With no GLTF present those milestones remain **buildable and
type-checkable but not visually verifiable** — their acceptance observables require a model.
Each will be implemented in full, and its verification recorded as pending until a model
exists. This is stated here so it is a known, accepted condition rather than a surprise at the
Milestone 9 gate.

| ID   | Assumption to validate                                                                  | Validated by | Fallback if invalid                                                                         |
| ---- | --------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------- |
| AV-1 | MediaPipe GPU delegate in a worker with `OffscreenCanvas` + `MediaStreamTrackProcessor` | T-6.4        | ADR-2 main-thread source (T-6.5), already planned                                           |
| AV-2 | R3F `useFrame` priority interaction with `EffectComposer`                               | T-5.2        | `frameloop="never"` + manual `advance()`                                                    |
| AV-3 | `onBeforeCompile` injection points on the pinned Three.js version                       | T-9.1        | Custom `ShaderMaterial` with reimplemented IBL — expensive; would trigger a schedule review |
| AV-4 | Luminance-threshold bloom sufficiency                                                   | T-15.6       | Selective bloom, requiring a B-3 renegotiation (+~6 ms)                                     |

---

## 3. Milestone Dependency Graph

```mermaid
flowchart LR
    M4[M4 Setup] --> M5[M5 Environment]
    M4 --> M6[M6 MediaPipe]
    M5 --> M6
    M6 --> M7[M7 Gestures]
    M5 --> M8[M8 Car loading]
    M7 --> M9[M9 Spawn]
    M8 --> M9
    M7 --> M10[M10 Selection]
    M8 --> M10
    M10 --> M11[M11 Doors]
    M10 --> M12[M12 Engine]
    M12 --> M13[M13 Wheels]
    M10 --> M13
    M9 & M11 & M12 & M13 --> M14[M14 UI]
    M14 --> M15[M15 Optimization]
    M15 --> M16[M16 Documentation]
```

**Why this order.** M5 and M6 are independent and could run in parallel, but M5 comes first because
it gives every later milestone something to look at — debugging hand tracking against a live scene
is far easier than against a blank page, and FR-BOOT-1 demands that ordering in the product anyway.
M8 depends only on M5, not on tracking, so the vehicle pipeline can be built and verified without a
camera. M9 requires both M7 and M8 because spawn is where gesture and vehicle first meet. M12
precedes M13 because FR-WHL-1 gates wheels on the engine running.

---

## 4. Milestone 4 — Project Setup

**Goal:** a compiling, lint-clean skeleton with boundaries and performance instrumentation already
enforced, so every later task is written under the constraints rather than retrofitted to them.

**Entry:** OD-3 resolved.

| ID     | Task                                                                                                                                                                                              | Deps   | Satisfies        | Verification                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------- | ---------------------------------------------------------------------------------------------------- |
| T-4.1  | Scaffold Vite + React + TypeScript project at the agreed root 🔒 OD-3                                                                                                                             | —      | —                | `npm run dev` serves; `npm run build` succeeds                                                       |
| T-4.2  | Strict TypeScript configuration — `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`                                          | T-4.1  | Code quality     | `tsc --noEmit` clean with all flags on                                                               |
| T-4.3  | ESLint + Prettier, zero-warning policy                                                                                                                                                            | T-4.1  | Code quality     | `npm run lint` exits 0                                                                               |
| T-4.4  | Import boundary enforcement: `import/no-cycle` + `import/no-restricted-paths` zones encoding the ARCHITECTURE §3.2 layer graph                                                                    | T-4.3  | ARCH §3.2        | A deliberate upward import (e.g. `state/` → `systems/`) fails the build                              |
| T-4.5  | Create the folder skeleton with per-folder `README` stating its boundary rule. **No barrel `index.ts` files** — barrels are the most common cause of import cycles and defeat tree-shaking (B-18) | T-4.4  | ARCH §3.1        | Structure matches ARCHITECTURE §3 exactly                                                            |
| T-4.6  | `types/` — core shared types: `HandFrame`, `GestureScore`, `Intent`, `VehicleRig`, `Fault`, `QualityTier`                                                                                         | T-4.5  | ARCH §5, §9.3    | Types compile; imported by nothing yet                                                               |
| T-4.7  | `config/` — every tunable from spec §10.2 and PERFORMANCE_BUDGET, typed and frozen                                                                                                                | T-4.6  | FR-REC-1..8      | No numeric literal for a tunable exists outside `config/`                                            |
| T-4.8  | Zustand store: nine slices per ARCHITECTURE §5.2, `subscribeWithSelector` middleware, cold-state-only rule documented in-file                                                                     | T-4.6  | ADR-3            | Slices compile independently; no slice imports another                                               |
| T-4.9  | `PerfProbe`: pre-allocated frame ring buffer, p50/p90/p99 computed at 1 Hz, named stage brackets, dev-only compile flag                                                                           | T-4.6  | B-1, PERF §16.1  | Probe reports frame percentiles on an empty canvas; adds < 0.05 ms when enabled, 0 when compiled out |
| T-4.10 | Bundle analysis + size assertion in the build against B-18 thresholds                                                                                                                             | T-4.1  | B-18             | Build fails when an artificial 800 KB import is added                                                |
| T-4.11 | `CapabilityGate`: probe WebGL2, WASM+SIMD, `getUserMedia`, Web Audio, secure context; render a panel naming the specific missing capability                                                       | T-4.5  | NFR-PLT-2/3/4    | Simulating each missing capability yields its own distinct message                                   |
| T-4.12 | App shell with separate error boundaries around canvas and HUD                                                                                                                                    | T-4.11 | ARCH §14.3       | A thrown error in the HUD leaves the canvas mounted, and vice versa                                  |
| T-4.13 | `DisposalRegistry` + `utils/pooling` primitives (object pool, scratch vectors)                                                                                                                    | T-4.6  | ARCH §4.6, §13.2 | Unit tests: registry disposes in reverse order; pool never allocates after warm-up                   |
| T-4.14 | `FaultRegistry` wired into `diagnosticsSlice` with the typed severity model                                                                                                                       | T-4.8  | ARCH §14.1       | A synthetic fault of each severity renders correctly                                                 |
| T-4.15 | npm scripts (`dev`, `build`, `lint`, `typecheck`, `perf`), bootstrap `README.md`                                                                                                                  | T-4.10 | —                | All scripts run clean                                                                                |
| T-4.16 | Initialize git + `.gitignore`, first commit — **requires your approval**, the workspace is currently not a repository                                                                             | T-4.15 | —                | Repo initialized, clean status                                                                       |

**Exit criteria:** empty app boots to the capability gate or an empty canvas; all scripts clean;
boundary rules provably enforced; perf probe live.
**Budget gate:** B-18.

---

## 5. Milestone 5 — Three.js Environment

**Goal:** the garage renders, drifts, and holds 60 FPS before any input or vehicle exists.

| ID     | Task                                                                                                             | Deps         | Satisfies                 | Verification                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------- | ------------ | ------------------------- | ---------------------------------------------------------------------------------------------------- |
| T-5.1  | `<Canvas>` configuration: ACES filmic tone mapping, colour management, DPR clamped by tier, `frameloop="always"` | T-4.12       | NFR-VIS-5                 | Renders a lit reference sphere with correct colour response                                          |
| T-5.2  | `FrameOrchestrator` — single `useFrame(0)`, ordered system array, per-stage brackets ⚠️ AV-2                     | T-5.1, T-4.9 | ADR-4                     | Systems execute in declared order, verified by logged sequence; composer still renders at priority 1 |
| T-5.3  | `CameraRig`: drift applied to a parent node, not the camera; slow, small-amplitude                               | T-5.2        | FR-CAM-1/3                | A still frame at any moment is compositionally sound; no gesture affects the camera                  |
| T-5.4  | Lightformer studio rig baked to a cubemap — no external HDRI                                                     | T-5.1        | FR-AST-8, FR-CAM-4        | Reference sphere shows blue-dominant key with correct IBL; zero network requests                     |
| T-5.5  | Reflective floor + grid, blurred reflection at reduced target resolution                                         | T-5.4        | FR-CAM-4/5, NFR-VIS-4     | Emissive test object reflects; reflection blurs with distance                                        |
| T-5.6  | Volumetric/depth-graded fog tuned not to flatten silhouettes                                                     | T-5.5        | FR-CAM-4, NFR-VIS-2       | Depth reads correctly; test object silhouette remains legible                                        |
| T-5.7  | Ambient particle field — static `Points`, vertex-shader motion from `uTime`, one draw call                       | T-5.6        | FR-CAM-4, NFR-PRF-4, B-16 | `renderer.info.render.calls` increases by exactly 1; zero CPU cost in stage brackets                 |
| T-5.8  | `EffectComposer` chain in the ARCHITECTURE §12.1 order: DoF → bloom → vignette → ACES                            | T-5.7        | NFR-VIS-1/5, B-3          | Per-effect cost measured individually against B-3 sub-budgets                                        |
| T-5.9  | `QualityController`: three tiers, p90 sampling, asymmetric hysteresis, sticky floor, user override               | T-5.8, T-4.9 | NFR-PRF-8                 | Artificial load triggers demotion once, never oscillates over 5 min                                  |
| T-5.10 | `renderer.info` sampling + GPU timer queries with disjoint handling                                              | T-5.8        | B-2, B-9, B-10            | Draw calls, triangles and GPU time reported; disjoint results discarded                              |
| T-5.11 | WebGL context loss/restore: rebuild composer targets, force material recompile, resume orchestrator              | T-5.8        | FR-ERR-4                  | `WEBGL_lose_context` forced loss and restore returns to a correct rendering state                    |
| T-5.12 | Leva dev panel, excluded from production builds                                                                  | T-5.9        | —                         | Absent from the production bundle (verified in the analyzer)                                         |

**Exit criteria:** empty garage renders at 60 FPS with drift, fog, reflections and post; tiers
demote correctly under load.
**Budget gate:** B-1, B-2, B-3, B-9, B-16, B-18.

---

## 6. Milestone 6 — MediaPipe Integration

**Goal:** metric, smoothed, temporally-reconstructed hand data — with no gesture logic whatsoever.

**Entry:** OD-2 resolved.

| ID     | Task                                                                                                            | Deps   | Satisfies             | Verification                                                                                          |
| ------ | --------------------------------------------------------------------------------------------------------------- | ------ | --------------------- | ----------------------------------------------------------------------------------------------------- |
| T-6.1  | Vendor MediaPipe WASM + `hand_landmarker.task` locally; pin versions 🔒 OD-2                                    | T-4.15 | FR-ERR-5, spec R-8    | DevTools shows zero third-party requests at runtime                                                   |
| T-6.2  | `CameraService`: constraint negotiation with fallback, exclusive stream ownership, DOMException → fault mapping | T-4.14 | FR-BOOT-2/3, FR-ERR-1 | Each of the four error cases produces its own distinct message and, where meaningful, a working retry |
| T-6.3  | `HandTrackingSource` interface: `init` / `bind` / `onSample` / `dispose`                                        | T-6.1  | ADR-2                 | Two implementations satisfy it without consumer changes                                               |
| T-6.4  | Worker source: `MediaStreamTrackProcessor` → `HandLandmarker` with GPU delegate ⚠️ AV-1                         | T-6.3  | ADR-2, NFR-PRF-1      | Inference within B-4; main-thread cost within B-5                                                     |
| T-6.5  | Main-thread fallback source                                                                                     | T-6.3  | ADR-2 fallback        | Produces identical `HandFrame` output to T-6.4                                                        |
| T-6.6  | Capability probe → source selection with automatic fallback on worker failure                                   | T-6.5  | ARCH §14.2            | Forcing worker failure silently falls back; a `warning` fault is recorded                             |
| T-6.7  | One Euro filter in `utils/`, applied per landmark component inside the worker                                   | T-4.13 | FR-REC-8              | Unit tests: converges on step input, low lag on ramp, low jitter on noisy-static input                |
| T-6.8  | Transferable buffer protocol with return-path recycling                                                         | T-6.4  | NFR-PRF-2, B-14       | Allocation profile flat over 60 s of tracking                                                         |
| T-6.9  | `SampleBuffer` + `TemporalReconstructor` with per-consumer `TemporalPolicy`                                     | T-6.8  | ADR-5, FR-TRK-2/3     | Sample age logged per frame; interpolated output is visibly smooth where 30 Hz raw output steps       |
| T-6.10 | `PalmFrameBuilder`: centroid, orthonormal basis, handedness-corrected normal, palm span from world landmarks    | T-6.9  | FR-SPC-3/4/7          | Palm span in metres stays stable (± 5%) as the hand moves near/far from camera                        |
| T-6.11 | Tracking-loss grace period with confidence decay and neutral-hover easing                                       | T-6.10 | FR-TRK-4, FR-CTX-3    | Hand leaves frame: no snap, no state loss; re-entry blends over ~300 ms                               |
| T-6.12 | Dev-only landmark visualization + optional dimmed webcam inset, off by default                                  | T-6.10 | FR-TRK-6              | Toggleable; default off; no full-screen video ever                                                    |
| T-6.13 | Lifecycle marks for load stages; `visibilitychange` suspension                                                  | T-6.2  | B-6, B-7, ARCH §4.6   | Load marks exported; hidden tab stops inference and releases the camera indicator                     |

**Exit criteria:** metric palm frame tracked smoothly at 60 Hz from 30 Hz inference; camera faults
all handled; zero runtime network calls.
**Budget gate:** B-4, B-5, B-6, B-7, B-14.

---

## 7. Milestone 7 — Gesture System

**Goal:** the full vocabulary recognized reliably, with intents produced — and nothing consuming them
yet.

| ID     | Task                                                                                                                     | Deps   | Satisfies              | Verification                                                                                               |
| ------ | ------------------------------------------------------------------------------------------------------------------------ | ------ | ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| T-7.1  | `GestureRegistry` + `GestureRecognizer` interface; registration is one array entry                                       | T-6.10 | FR-GST-14              | Adding a trivial recognizer touches exactly three files: recognizer, registry, config                      |
| T-7.2  | Pooled score/output structs; recognizers write into caller-supplied outputs                                              | T-4.13 | FR-REC-3, NFR-PRF-2    | Zero allocation across all recognizers over 60 s                                                           |
| T-7.3  | Recognizers — group A: `openPalm`, `point`, `pinch` (continuous strength)                                                | T-7.2  | FR-GST-1/2/9           | Fixture tests pass; all distances normalized by palm span                                                  |
| T-7.4  | Recognizers — group B: `fist`, `thumbsUp`                                                                                | T-7.2  | FR-GST-5/8             | Fixture tests pass; mutually exclusive by construction                                                     |
| T-7.5  | Recognizers — group C: `peace`, `threeFingers`                                                                           | T-7.2  | FR-GST-6/7             | Fixture tests pass; mutually exclusive by construction                                                     |
| T-7.6  | `wristRoll` continuous recognizer from the palm frame                                                                    | T-7.2  | FR-GST-4               | Roll delta tracks wrist rotation without gimbal artefacts                                                  |
| T-7.7  | Evaluator: scoring, single-winner arbitration                                                                            | T-7.6  | FR-REC-6               | Never more than one discrete gesture active per hand                                                       |
| T-7.8  | Temporal gate: hold window, release hysteresis, re-trigger cooldown                                                      | T-7.7  | FR-REC-4/7, spec §10.2 | Score oscillating at the threshold produces no flicker                                                     |
| T-7.9  | Landmark fixture recorder (dev tool) + recorded fixture set covering all eight gestures across hand sizes and both hands | T-6.12 | FR-REC-3               | Fixtures replay deterministically with no camera present                                                   |
| T-7.10 | Recognizer unit test suite against fixtures                                                                              | T-7.9  | G-3                    | All recognizers pass; suite runs headless in CI                                                            |
| T-7.11 | **Confusion-pair verification**: peace vs three-finger, fist vs thumbs-up                                                | T-7.10 | FR-REC-9               | Zero false positives across 10 consecutive deliberate attempts per gesture, both hands                     |
| T-7.12 | `Intent` types, `IntentResolver`, pooled `IntentQueue`                                                                   | T-7.8  | ADR §1.2, FR-GST-15    | Pinch resolves to different intents purely from selection context; no recognizer references a vehicle part |
| T-7.13 | Leva-driven threshold tuning pass against live input                                                                     | T-7.11 | spec §10.2             | Final values committed to `config/`; tuning rationale recorded                                             |

**Exit criteria:** every gesture fires reliably and exclusively; intents emitted and logged; input
pipeline within B-5.
**Budget gate:** B-5, B-14.

---

## 8. Milestone 8 — Car Loading

**Goal:** any conforming GLTF loads, validates, normalizes, and produces a rig.

**Entry:** OD-1 resolved.

| ID         | Task                                                                                                                     | Deps  | Satisfies            | Verification                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ | ----- | -------------------- | ---------------------------------------------------------------------------------- |
| T-8.1      | `VehicleLoader` with Draco, Meshopt and KTX2 decoders, shared and disposed                                               | T-5.1 | FR-AST-1/2           | Loads compressed and uncompressed variants; decoder workers terminated at shutdown |
| T-8.2      | `PartResolver`: ordered case-insensitive name patterns from config, single traversal, each mesh matched once             | T-8.1 | FR-AST-5, G-4        | Renaming a part in config re-resolves with no code change                          |
| T-8.3      | `ContractValidator` producing a structured found/matched/degraded report                                                 | T-8.2 | FR-AST-7             | Deliberately incomplete model degrades named features and throws nothing           |
| T-8.4      | Asset audit in the report: triangles, textures, texture bytes, materials, mesh count, estimated draw calls               | T-8.3 | B-9, B-10, B-11      | Over-budget asset is flagged at import, not at profiling time                      |
| T-8.5      | `NormalizationPass`: measure bounds, uniform-scale longest axis to 0.35 m, apply configured orientation correction       | T-8.3 | FR-SPC-6, FR-AST-3/4 | Models authored in cm and m both land at identical on-screen size                  |
| T-8.6      | `PivotBuilder`: derive door hinge and wheel axes from bounds; per-model override in config                               | T-8.5 | FR-AST-5             | Derived axes visualized in dev; overrides take precedence                          |
| T-8.7      | `VehicleRig` assembly: node refs, derived axes, material refs, shared uniforms, explicit interactive-mesh array          | T-8.6 | ARCH §10.1           | Rig is plain data; not in the store, not React state                               |
| T-8.8      | Scene graph nodes: `HologramAnchor` → `FloatOffset` → `VehicleOrientation` → `NormalizationNode`                         | T-8.7 | ARCH §6.3            | Each node has exactly one writing system                                           |
| T-8.9      | Failure states: missing / invalid / partial model, each named in the HUD                                                 | T-8.3 | FR-ERR-3             | Each case produces its own message; app never blanks or crashes                    |
| ~~T-8.10~~ | ~~Development proxy vehicle from primitives~~ — **struck by OD-1.** No fabricated geometry, in any build, under any flag | —     | —                    | Not implemented                                                                    |
| T-8.11     | Raycast proxy geometry generation for interactive parts                                                                  | T-8.7 | B-5                  | Raycast cost within its 0.7 ms sub-budget                                          |

**Exit criteria:** conforming model loads, validates, normalizes and rigs; missing parts degrade
gracefully with a report.
**Budget gate:** B-8, B-9, B-10, B-11.

---

## 9. Milestone 9 — Hologram Spawn Sequence

**Goal:** the six-phase materialization from spec §7.4, driven by open palm.

| ID     | Task                                                                                                              | Deps          | Satisfies                 | Verification                                                                              |
| ------ | ----------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------- | ----------------------------------------------------------------------------------------- |
| T-9.1  | `MaterialPatcher`: `onBeforeCompile` on `MeshPhysicalMaterial`, shared uniforms object ⚠️ AV-3                    | T-8.7         | ADR-7, ADR-10             | All vehicle materials reference one uniforms object; one write updates every surface      |
| T-9.2  | Hologram shader terms: fresnel rim, scanlines, depth-aware transparency, dissolve threshold                       | T-9.1         | NFR-VIS-3                 | Reads as volume with structure, not flat additive blue; writes depth in solid phase       |
| T-9.3  | `MeshSurfaceSampler` — sample per-particle target positions from the loaded vehicle surface at load               | T-8.7         | FR-SPN-1                  | Particles converge into the vehicle's actual silhouette                                   |
| T-9.4  | Spawn particle system: `Points`, vertex-shader gather → spiral → converge driven by `uMaterialize`, one draw call | T-9.3         | FR-SPN-1, NFR-PRF-4, B-16 | One draw call; zero CPU per frame                                                         |
| T-9.5  | GSAP spawn timeline — created paused, advanced by the orchestrator                                                | T-9.2         | ADR-8, FR-SPN-1           | Phase boundaries land within ±20 ms of the spec §7.4 table; timeline is scrubbable in dev |
| T-9.6  | `SpawnSystem` driving uniforms, particles and phase transitions                                                   | T-9.5         | FR-SPN-1                  | Full sequence completes in ~1.0 s                                                         |
| T-9.7  | Interruption safety: tracking loss mid-spawn completes the sequence, then applies grace behaviour                 | T-9.6         | FR-SPN-3                  | Hand removed at each phase boundary never leaves a partially-materialized vehicle         |
| T-9.8  | Idle float: continuous low-amplitude, slow-period vertical motion on `FloatOffset`                                | T-9.6         | FR-SPN-5                  | Reads as alive, not as bobbing                                                            |
| T-9.9  | `AudioEngine` core: unlock-on-gesture, master bus, boot and pulse cues, global mute                               | T-4.13        | FR-AUD-1/2/4              | Audio unlocks on first gesture; mute reachable at all times                               |
| T-9.10 | Wire open palm → spawn; once per session, re-trigger is a no-op                                                   | T-9.7, T-7.12 | FR-GST-1, FR-SPN-4        | Repeated open palms do not re-spawn                                                       |
| T-9.11 | Hologram anchor: position from palm frame at 0.175 m along the palm normal, interpolated policy                   | T-9.8, T-6.10 | FR-SPC-5, ADR-5           | Offset stays metrically constant as the user leans toward and away from the camera        |

**Exit criteria:** open palm materializes the vehicle through all six phases with audio, settling
into idle float above the palm.
**Budget gate:** B-2, B-3, B-16, B-17.

---

## 10. Milestone 10 — Object Selection

| ID     | Task                                                                                       | Deps           | Satisfies          | Verification                                                            |
| ------ | ------------------------------------------------------------------------------------------ | -------------- | ------------------ | ----------------------------------------------------------------------- |
| T-10.1 | Pointer ray: origin at index tip, direction PIP→TIP, extrapolation temporal policy         | T-9.11         | FR-SEL-1, ADR-5    | Ray tracks the finger with no perceptible lag                           |
| T-10.2 | `SelectionSystem` raycast at 30 Hz against the explicit interactive set and proxy geometry | T-10.1, T-8.11 | FR-SEL-2, B-5      | Never raycasts `scene.children`; within sub-budget                      |
| T-10.3 | Hover glow via the shared uniforms path                                                    | T-10.2         | FR-SEL-3, FR-SEL-5 | Glow visible ≤ 100 ms from intersection                                 |
| T-10.4 | Selection outline + HUD part label                                                         | T-10.3         | FR-SEL-4           | Selected part visually distinct from hovered                            |
| T-10.5 | Dwell-to-select and empty-dwell-to-clear timers                                            | T-10.4         | FR-SEL-7           | Neither fires accidentally during normal sweeping motion                |
| T-10.6 | Selection persistence after pointing stops                                                 | T-10.5         | FR-SEL-6           | Point, lower hand, pinch — selection survives                           |
| T-10.7 | Interaction state machine including `Grabbing`, `Manipulating`, `Settling`                 | T-10.6         | ARCH §9.2          | A new grab during settling is handled correctly, not dropped or doubled |
| T-10.8 | Selection tick audio cue                                                                   | T-10.4         | FR-AUD-2           | Fires on selection change only, never on hover churn                    |

**Exit criteria:** pointing hovers and selects reliably; selection persists; state machine handles
release-then-regrab.
**Budget gate:** B-5.

---

## 11. Milestone 11 — Door Interactions

| ID     | Task                                                                              | Deps           | Satisfies           | Verification                                                         |
| ------ | --------------------------------------------------------------------------------- | -------------- | ------------------- | -------------------------------------------------------------------- |
| T-11.1 | `DoorController`: per-door critically-damped spring, clamped `[0°, 72°]`          | T-10.7         | FR-DOR-1/2          | Ease in and out; no overshoot past the limit; frame-rate independent |
| T-11.2 | Clip-vs-procedural resolution — authored clips take precedence, mixer writes last | T-11.1         | FR-DOR-3, FR-AST-6  | Both paths produce equivalent user-visible behaviour                 |
| T-11.3 | Peace → passenger door, three fingers → driver door                               | T-11.2, T-7.12 | FR-GST-6/7          | Correct door every time; confusion pair holds under real use         |
| T-11.4 | Fist → close all doors, and clear selection                                       | T-11.3         | FR-GST-5, FR-SEL-7  | Both doors close together, easing correctly                          |
| T-11.5 | Pinch + door selected → continuous angle control                                  | T-11.3         | FR-GST-11, FR-DOR-4 | Angle tracks the hand; clamped at both limits                        |
| T-11.6 | Release settling to the nearer limit via the `Settling` state                     | T-11.5         | FR-DOR-4            | Release at 30° closes; at 50° opens; never stalls mid-travel         |
| T-11.7 | Door open/close audio cues                                                        | T-11.6         | FR-AUD-2            | Cue timing matches motion, not the intent                            |

**Exit criteria:** both doors independently openable by gesture and by continuous pinch control,
with correct settling.
**Budget gate:** B-17.

---

## 12. Milestone 12 — Engine Interactions

| ID     | Task                                                                                  | Deps           | Satisfies        | Verification                                                   |
| ------ | ------------------------------------------------------------------------------------- | -------------- | ---------------- | -------------------------------------------------------------- |
| T-12.1 | `EngineController`: single `intensity` value driving the staged ramp                  | T-10.7         | FR-ENG-6, ADR-7  | One uniform write updates every emissive surface               |
| T-12.2 | Staged sequence: headlights → brake lights → dashboard → exhaust                      | T-12.1         | FR-ENG-2         | Stages are individually perceptible, not simultaneous          |
| T-12.3 | Idle vibration: sub-millimetre amplitude, irregular period                            | T-12.2         | FR-ENG-4         | Reads as engine presence, never as a rendering artefact        |
| T-12.4 | Procedural engine synthesis: oscillator bank, filtered noise, LFO lope, gain envelope | T-9.9          | FR-AUD-3         | Convincing idle with no sample asset; starts and stops cleanly |
| T-12.5 | Spatialize the engine source at the vehicle; listener synced at 10 Hz                 | T-12.4         | FR-AUD-5         | Engine audio tracks the vehicle; all other cues remain neutral |
| T-12.6 | Thumbs up → start engine; idempotent; state persists for the session                  | T-12.2, T-7.12 | FR-ENG-1/5       | Repeat thumbs up is a no-op; state survives tracking loss      |
| T-12.7 | Verify emissive HDR values bloom correctly under the B-3 threshold approach           | T-12.2         | NFR-VIS-1, ADR-9 | Lights bloom; nothing else does; no full-frame haze            |

**Exit criteria:** thumbs up starts the engine with staged lighting, vibration and procedural audio;
state persists.
**Budget gate:** B-3, B-17.

---

## 13. Milestone 13 — Wheel Interactions

| ID     | Task                                                                             | Deps   | Satisfies           | Verification                                                     |
| ------ | -------------------------------------------------------------------------------- | ------ | ------------------- | ---------------------------------------------------------------- |
| T-13.1 | `WheelController`: per-wheel angular velocity integration with friction          | T-12.6 | FR-WHL-4/5          | Frame-rate independent; comes to rest smoothly                   |
| T-13.2 | Pinch-drag → angular velocity mapping from hand movement magnitude and direction | T-13.1 | FR-GST-10, FR-WHL-3 | Direction and speed both feel proportionate                      |
| T-13.3 | Rotation applied to the wheel pivot only; calipers held fixed                    | T-13.1 | FR-WHL-6            | Calipers do not rotate with the wheel                            |
| T-13.4 | Engine gating — wheel interaction unavailable until the engine runs              | T-13.2 | FR-WHL-1            | Pre-start pinch on a wheel does nothing, and says why in the HUD |
| T-13.5 | Independent per-wheel state                                                      | T-13.3 | FR-WHL-5            | Four wheels spin at four different rates simultaneously          |
| T-13.6 | Release inertia tuning                                                           | T-13.5 | FR-WHL-4            | Deceleration reads as physical, not as a timed fade              |

**Exit criteria:** wheels highlight, spin from pinch-drag, and decelerate under inertia,
independently and only with the engine running.
**Budget gate:** B-17.

---

## 14. Milestone 14 — UI

| ID      | Task                                                                                               | Deps   | Satisfies              | Verification                                                    |
| ------- | -------------------------------------------------------------------------------------------------- | ------ | ---------------------- | --------------------------------------------------------------- |
| T-14.1  | `components/` primitives: `Panel`, `Readout`, `StatusDot`, `KeyHint` — props only, no store access | T-4.5  | ARCH §3.1              | No domain imports; reusable across HUD and diagnostics          |
| T-14.2  | Top-left HUD: FPS, tracking status, current gesture, selected object                               | T-14.1 | FR-HUD-1               | All four update correctly during a full interaction session     |
| T-14.3  | Bottom gesture cheat sheet, compact and always visible                                             | T-14.1 | FR-HUD-2, R-6          | A first-time user can operate the app from it alone             |
| T-14.4  | Telemetry throttle: orchestrator → store at 10 Hz                                                  | T-14.2 | FR-HUD-4               | React DevTools profiler shows ~10 renders/s for the HUD, not 60 |
| T-14.5  | Fault and diagnostic panels rendering the `FaultRegistry`, with retry affordances                  | T-14.1 | FR-ERR-1/2/3, ARCH §14 | Every fault code renders its specific message                   |
| T-14.6  | Permission and onboarding copy, including the on-device privacy statement                          | T-14.5 | FR-BOOT-2, G-6         | Copy is accurate — verified against T-6.13 network evidence     |
| T-14.7  | Diagnostic webcam inset — small, dimmed, toggleable, default off                                   | T-14.5 | FR-TRK-6               | Never full-screen; default off                                  |
| T-14.8  | Controls: quality tier selector, mute toggle                                                       | T-14.5 | NFR-PRF-8, FR-AUD-4    | Tier override pins the tier and disables automation             |
| T-14.9  | Layout audit — HUD must not occlude the vehicle's central region                                   | T-14.8 | FR-HUD-5               | Verified at 1920×1080 and 2560×1440                             |
| T-14.10 | Budget readouts in the diagnostics panel                                                           | T-14.4 | PERF §16.1             | Live status for every instrumented budget                       |

**Exit criteria:** complete HUD updating at 10 Hz with faults, cheat sheet and controls; no
occlusion; no 60 Hz React renders.
**Budget gate:** B-1, B-12.

---

## 15. Milestone 15 — Optimization

**Goal:** close the gaps the probe has been reporting since Milestone 4. This is a _closing_ pass,
not a discovery pass — that is the whole reason instrumentation landed first.

| ID      | Task                                                                          | Deps    | Satisfies        | Verification                                                                                 |
| ------- | ----------------------------------------------------------------------------- | ------- | ---------------- | -------------------------------------------------------------------------------------------- |
| T-15.1  | Scripted 60 s gate session: spawn → select → doors → engine → wheels → rotate | T-14.10 | PERF §16.3       | Reproducible; emits `perf-report.json`                                                       |
| T-15.2  | Allocation profile over steady state                                          | T-15.1  | B-14, NFR-PRF-2  | **No allocation bars during steady state** in the allocation timeline                        |
| T-15.3  | 10-minute leak session with heap regression                                   | T-15.1  | B-13, DoD #4     | Growth within B-13; no detached nodes; no undisposed GPU resources                           |
| T-15.4  | Per-stage attribution against every timing budget                             | T-15.1  | B-1..B-5         | Each stage within budget, or a written waiver                                                |
| T-15.5  | Draw call, triangle and texture reduction to bring B-9/B-10/B-11 into budget  | T-15.4  | B-9, B-10, B-11  | Post-optimization figures recorded against pre                                               |
| T-15.6  | Bloom threshold sufficiency verification ⚠️ AV-4                              | T-15.4  | NFR-VIS-1, ADR-9 | Emissives and speculars bloom; nothing else. If insufficient, B-3 is renegotiated explicitly |
| T-15.7  | Quality tier tuning and 5-minute oscillation test                             | T-15.4  | NFR-PRF-8        | Demotes under load; never oscillates; sticky floor holds                                     |
| T-15.8  | Bundle audit: namespace imports, split integrity, Leva exclusion              | T-15.1  | B-18             | All chunks within budget; no chunk collapsed back into entry                                 |
| T-15.9  | GC / long-task correlation pass                                               | T-15.2  | B-15, NFR-PRF-3  | No GC pause > 5 ms in steady state                                                           |
| T-15.10 | Waiver register: any remaining breach documented with owner and rationale     | T-15.9  | PERF §16.2       | `KNOWN_LIMITATIONS.md` entries exist for every unresolved breach                             |

**Exit criteria:** every budget within failure threshold or explicitly waived; `perf-report.json`
archived.
**Budget gate:** all 18.

---

## 16. Milestone 16 — Documentation Review

| ID      | Task                                                                                                                                                                                                                                 | Deps    | Satisfies        | Verification                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- | ---------------- | ------------------------------------------------------------ |
| T-16.1  | `README.md`: what it is, requirements, setup, model drop instructions, running, troubleshooting                                                                                                                                      | T-15.10 | G-5              | A clean machine reaches a running app from the README alone  |
| T-16.2  | `GUIDE.md`: MediaPipe, landmarks, gesture recognition, Three.js, R3F, raycasting, interpolation, damping, animation, selection, hologram effects, inter-subsystem communication, extension — beginner-level, with Mermaid throughout | T-16.1  | G-5, spec §GUIDE | Explains _why_ for every design decision, not just _what_    |
| T-16.3  | `GESTURES.md`: vocabulary, landmark definitions, thresholds, tuning guide, how to add one                                                                                                                                            | T-16.2  | FR-GST-14        | Adding a gesture is followable end-to-end from this document |
| T-16.4  | `OPTIMIZATION.md`: techniques applied, measured before/after, and what was rejected                                                                                                                                                  | T-15.10 | G-5              | Cross-references `perf-report.json`                          |
| T-16.5  | `ROADMAP.md`: the §17 extensibility seams as concrete future work                                                                                                                                                                    | T-16.2  | ARCH §17         | Each item names its seam                                     |
| T-16.6  | `KNOWN_LIMITATIONS.md`: waivers, unimplemented requirements, browser and hardware caveats                                                                                                                                            | T-15.10 | DoD #1           | Every waived requirement appears                             |
| T-16.7  | `CHANGELOG.md`: per-milestone history including warnings raised and resolved                                                                                                                                                         | T-16.6  | PERF §16.2       | Complete from Milestone 1                                    |
| T-16.8  | Reconcile `PROJECT_SPEC.md` and `ARCHITECTURE.md` against the built system; record deviations                                                                                                                                        | T-16.7  | —                | No document claims behaviour the code does not have          |
| T-16.9  | Documentation accuracy audit: every code reference, path and API in the docs verified against the source                                                                                                                             | T-16.8  | G-5              | Zero stale references                                        |
| T-16.10 | Definition-of-done checklist from spec §16, item by item                                                                                                                                                                             | T-16.9  | spec §16         | All eight items demonstrably satisfied                       |

**Exit criteria:** all ten documents complete, accurate, and consistent with the built system.

---

## 17. Continuous Tasks

Not milestone-scoped. Verified at every gate.

| ID  | Task                                                                             | Rationale                                                  |
| --- | -------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| C-1 | Update affected documentation within the task that changes behaviour             | Documentation written later is documentation written wrong |
| C-2 | Run the relevant budget gate at every milestone exit                             | PERF §16.2                                                 |
| C-3 | Placeholder audit — no unapproved stub, fake, or hardcoded value survives a gate | Spec DoD #8                                                |
| C-4 | Zero TypeScript errors, zero ESLint warnings, continuously                       | Spec DoD #5                                                |
| C-5 | Record every architectural deviation as an ADR amendment when it happens         | Keeps ARCHITECTURE.md truthful rather than aspirational    |

---

## 18. Traceability

Every functional requirement group maps to the milestone that implements it. Absence from this table
would mean an unimplemented requirement.

| Requirement group | Milestone(s)     | Primary tasks                                       |
| ----------------- | ---------------- | --------------------------------------------------- |
| FR-CTX-*          | 6, 7, 10         | T-6.11, T-7.8, T-10.6                               |
| FR-BOOT-*         | 4, 5, 6          | T-4.11, T-5.1, T-6.2, T-6.13                        |
| FR-TRK-*          | 6                | T-6.4, T-6.9, T-6.11, T-6.12                        |
| FR-SPC-*          | 6, 8, 9          | T-6.10, T-8.5, T-9.11                               |
| FR-GST-*          | 7, 9, 11, 12, 13 | T-7.3–T-7.6, T-7.12, T-9.10, T-11.3, T-12.6, T-13.2 |
| FR-REC-*          | 6, 7             | T-6.7, T-7.2, T-7.7, T-7.8, T-7.11                  |
| FR-SPN-*          | 9                | T-9.4–T-9.10                                        |
| FR-SEL-*          | 10               | T-10.1–T-10.8                                       |
| FR-DOR-*          | 11               | T-11.1–T-11.7                                       |
| FR-ENG-*          | 12               | T-12.1–T-12.7                                       |
| FR-WHL-*          | 13               | T-13.1–T-13.6                                       |
| FR-CAM-*          | 5                | T-5.3–T-5.8                                         |
| FR-HUD-*          | 14               | T-14.2–T-14.9                                       |
| FR-AUD-*          | 9, 12            | T-9.9, T-12.4, T-12.5                               |
| FR-AST-*          | 5, 8, 11         | T-5.4, T-8.1–T-8.6, T-11.2                          |
| FR-STA-*          | 6, 10            | T-6.11, T-10.7                                      |
| FR-ERR-*          | 4, 5, 6, 8, 14   | T-4.11, T-4.14, T-5.11, T-6.2, T-8.9, T-14.5        |
| NFR-PRF-*         | 4, 5, 6, 15      | T-4.9, T-5.9, T-6.8, T-15.1–T-15.9                  |
| NFR-VIS-*         | 5, 9, 12, 15     | T-5.5–T-5.8, T-9.2, T-12.7, T-15.6                  |
| NFR-PLT-*         | 4                | T-4.11                                              |

**Totals:** 13 milestones, 134 milestone tasks + 5 continuous tasks, 3 open decisions, 4 assumptions
pending validation.

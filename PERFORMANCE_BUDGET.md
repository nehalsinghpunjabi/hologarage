# HoloGarage — Performance Budget

| Field      | Value                                              |
| ---------- | -------------------------------------------------- |
| Product    | HoloGarage                                         |
| Document   | PERFORMANCE_BUDGET.md                              |
| Status     | Draft — awaiting approval                          |
| Version    | 0.1.0                                              |
| Date       | 2026-07-29                                         |
| Depends on | `PROJECT_SPEC.md` v0.1.0, `ARCHITECTURE.md` v0.1.0 |

This document turns the spec's performance requirements (NFR-PRF-*) into **measurable, enforceable
budgets**. It exists so that performance is a constraint applied continuously during implementation,
not an optimization pass discovered at the end.

Every budget below is binding. A milestone does not pass its exit gate while a **failure** threshold
is breached.

---

## 1. How to Read This Document

### 1.1 Threshold semantics

| Level       | Meaning                                                                | Consequence                                                                       |
| ----------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Target**  | The value the system is designed to hit under normal conditions        | No action                                                                         |
| **Warning** | Degraded but shippable. Something has regressed and must be understood | Logged as a fault (`severity: 'warning'`), investigated before the next milestone |
| **Failure** | Violates a spec requirement                                            | **Blocks the milestone exit gate.** Fix or obtain an explicit, documented waiver  |

Warning is deliberately placed close to target, not close to failure. A threshold that only fires
when the app is already broken provides no early signal, which defeats the purpose of measuring.

### 1.2 Reference conditions

All budgets are stated for the spec §8.1 reference hardware at the **`BALANCED`** quality tier,
1920×1080, device pixel ratio clamped to 1.5, with hand tracking active and the vehicle spawned.
That is the representative steady state — an idle empty scene is not a meaningful measurement.

### 1.3 Statistics

Budgets are expressed as **percentiles, never means**. A mean frame time hides exactly the periodic
spikes users perceive as stutter: a system alternating 8 ms and 26 ms averages 17 ms and looks
broken. Unless stated otherwise:

- **p50** — typical behaviour
- **p90** — the budget-governing statistic; this is what "the app feels like"
- **p99** — spike detection

Measurement windows are 10 s rolling for live telemetry, 60 s for gate verification.

### 1.4 Per-tier scaling

`BALANCED` is the reference. Other tiers scale the render-side budgets; input and logic budgets do
not change, because they are not what tiers control.

| Budget family      | `PERFORMANCE`                     | `BALANCED` | `HIGH` |
| ------------------ | --------------------------------- | ---------- | ------ |
| Render + post time | ×0.6                              | ×1.0       | ×1.6   |
| Draw calls         | ×0.7                              | ×1.0       | ×1.2   |
| Particles          | ×0.4                              | ×1.0       | ×2.0   |
| Texture memory     | ×0.6                              | ×1.0       | ×1.0   |
| Frame time target  | unchanged — 16.6 ms at every tier |            |        |

The frame time target never scales. Tiers exist to _hold_ 60 FPS on weaker hardware, not to permit
a worse frame rate.

---

## 2. Budget Summary

| #    | Budget                          | Target     | Warning         | Failure       |
| ---- | ------------------------------- | ---------- | --------------- | ------------- |
| B-1  | Frame time (p90)                | ≤ 16.6 ms  | > 18.0 ms       | > 22.0 ms     |
| B-2  | Scene render (CPU submit + GPU) | ≤ 8.0 ms   | > 9.5 ms        | > 12.0 ms     |
| B-3  | Post-processing                 | ≤ 4.0 ms   | > 5.0 ms        | > 6.5 ms      |
| B-4  | Hand inference (worker)         | ≤ 20 ms    | > 26 ms         | > 33 ms       |
| B-5  | Main-thread input cost          | ≤ 2.0 ms   | > 2.5 ms        | > 3.5 ms      |
| B-6  | Time to first frame             | ≤ 1.2 s    | > 1.8 s         | > 2.5 s       |
| B-7  | Time to `READY` (cold)          | ≤ 4.0 s    | > 5.0 s         | > 6.5 s       |
| B-8  | Vehicle asset ready             | ≤ 3.0 s    | > 4.5 s         | > 6.0 s       |
| B-9  | Draw calls                      | ≤ 120      | > 150           | > 200         |
| B-10 | Triangles rendered              | ≤ 1.0 M    | > 1.5 M         | > 2.5 M       |
| B-11 | Texture memory                  | ≤ 256 MB   | > 384 MB        | > 512 MB      |
| B-12 | JS heap (steady)                | ≤ 250 MB   | > 350 MB        | > 500 MB      |
| B-13 | Heap growth                     | ≤ 1 MB/min | > 3 MB/min      | > 10 MB/min   |
| B-14 | Per-frame allocation            | 0 B        | > 0 B sustained | > 64 KB/frame |
| B-15 | GC pause                        | ≤ 2 ms     | > 5 ms          | > 16 ms       |
| B-16 | Particles                       | ≤ 10 000   | > 15 000        | > 25 000      |
| B-17 | Animation CPU                   | ≤ 0.5 ms   | > 1.0 ms        | > 2.0 ms      |
| B-18 | Entry bundle (gzip)             | ≤ 300 KB   | > 450 KB        | > 700 KB      |

---

## 3. B-1 — Frame Time

The governing budget. Every other timing budget is a subdivision of this one.

|         | Value                                                                                           |
| ------- | ----------------------------------------------------------------------------------------------- |
| Target  | p90 ≤ 16.6 ms (60 FPS)                                                                          |
| Warning | p90 > 18.0 ms sustained 3 s                                                                     |
| Failure | p90 > 22.0 ms sustained 3 s, **or** p99 > 50 ms (visible hitch), **or** mean FPS < 58 over 60 s |

**Allocation** (spec §8.2, unchanged):

| Stage                        | Budget | Owner                              |
| ---------------------------- | ------ | ---------------------------------- |
| Scene render                 | 8.0 ms | `scene/`, `models/MaterialPatcher` |
| Post-processing              | 4.0 ms | `scene/Effects`                    |
| Gesture pipeline (amortized) | 2.0 ms | `perception/`, `gestures/`         |
| Application logic            | 1.0 ms | `systems/`, `intent/`              |
| Headroom                     | 1.6 ms | —                                  |

### Measurement

- **Live:** `FrameOrchestrator` records `performance.now()` deltas into a pre-allocated ring buffer
  (1024 samples). Percentiles computed once per second, not per frame.
- **Per-stage:** the orchestrator brackets each system in the §6.2 execution list. Instrumentation
  compiles out of production builds via a build-time flag so measurement never costs what it
  measures.
- **Hitches:** `PerformanceObserver` on `longtask` entries; any entry > 50 ms is captured with the
  active system name.
- **Gate verification:** 60 s scripted interaction session (spawn → select → doors → engine →
  wheels → rotate), percentiles exported to `perf-report.json`.

### Optimization strategy

Applied in order, cheapest first. Each step is only taken if the previous did not recover budget.

1. Confirm the cost is real, not instrumentation overhead (measure with probes disabled).
2. Attribute to a stage — the per-stage brackets tell you which budget is actually breached; fix
   that budget's section, not this one.
3. Reduce device pixel ratio before reducing visual features. DPR is the single highest-leverage
   render lever and the least perceptible at 1.5 → 1.25.
4. Demote quality tier (automatic, NFR-PRF-8).
5. Only then, redesign the offending subsystem.

---

## 4. B-2 — Scene Render Time

|         | Value     |
| ------- | --------- |
| Target  | ≤ 8.0 ms  |
| Warning | > 9.5 ms  |
| Failure | > 12.0 ms |

Covers scene traversal, draw call submission, and GPU execution of the main pass. Excludes post.

### Measurement

- **GPU:** `EXT_disjoint_timer_query_webgl2` where the browser exposes it, respecting the disjoint
  flag (results are discarded when disjoint is set — a timer query that ignores this reports
  fiction). Where unavailable, fall back to CPU submission time plus the Chrome DevTools **GPU**
  track for periodic manual verification.
- **CPU:** `performance.now()` bracketing the composer's scene pass.
- **Structural:** `renderer.info.render` for calls, triangles, and points per frame.

### Optimization strategy

1. **Draw calls before geometry.** Submission overhead usually dominates before triangle count does
   at these scales — see B-9.
2. **Shadow map resolution and cascade count.** Shadows are typically the largest single cost in a
   dark scene with one key light.
3. **Floor reflection resolution.** `MeshReflectorMaterial` renders the scene again into a target;
   halving its resolution is nearly free visually once blur is applied (NFR-VIS-4) and saves
   substantially.
4. **Material count.** Every distinct material is a shader program and a state change; merge where
   the GLTF permits.
5. **Frustum culling correctness.** Verify bounding volumes after the normalization pass (§10.1 of
   ARCHITECTURE) — a wrong bounding sphere silently disables culling.
6. **Overdraw.** The hologram material writes depth in its solid phase specifically to bound
   transparent overdraw; verify this holds after any material change.

---

## 5. B-3 — Post-Processing Time

|         | Value    |
| ------- | -------- |
| Target  | ≤ 4.0 ms |
| Warning | > 5.0 ms |
| Failure | > 6.5 ms |

Per-effect sub-budgets, measured independently so a regression is attributable:

| Effect            | Budget | Notes                                            |
| ----------------- | ------ | ------------------------------------------------ |
| Depth of field    | 1.6 ms | Most expensive; bokeh scale is the dominant term |
| Bloom             | 1.4 ms | Mip chain depth is the dominant term             |
| Vignette          | 0.2 ms | Trivial                                          |
| Tone mapping      | 0.3 ms | Trivial                                          |
| Composer overhead | 0.5 ms | Buffer copies, target switches                   |

### Measurement

Enable one effect at a time in a diagnostic mode and record the delta against a no-post baseline.
Cumulative measurement is misleading here because effects share render targets and their costs are
not additive.

### Optimization strategy

1. Reduce bloom mip levels before reducing bloom intensity — visually near-identical, materially
   cheaper.
2. Render DoF at half resolution and upsample; out-of-focus content is by definition low-frequency,
   so the resolution loss is not perceptible.
3. Ensure the composer uses half-float targets only where HDR range is genuinely needed; full float
   is rarely justified.
4. Verify no redundant target copies between passes — the most common source of silent post cost.
5. Tier down: `PERFORMANCE` disables DoF entirely and reduces the bloom mip chain.

**Note (AV-4):** if ADR-9's luminance-threshold bloom proves insufficient for NFR-VIS-1, selective
bloom costs a full additional scene pass — approximately +6 ms, which exceeds this entire budget.
That is why ADR-9 chose as it did, and any reconsideration must come with a corresponding budget
renegotiation.

---

## 6. B-4 — Hand Inference Time

|         | Value                          |
| ------- | ------------------------------ |
| Target  | ≤ 20 ms per inference          |
| Warning | > 26 ms                        |
| Failure | > 33 ms (cannot sustain 30 Hz) |

The 33 ms failure threshold is not arbitrary: it is the 30 Hz sample period (FR-TRK-2). Exceeding it
means samples queue and input latency grows without bound.

**Critical property:** this budget lives on the **worker thread** (ADR-2). Its consumption does not
draw from B-1. The main thread's only cost is receiving the transferred buffer, which is B-5.

### Measurement

- `performance.now()` bracketing `detectForVideo` inside the worker, posted with each sample.
- Effective sample rate measured on the main thread as the inverse of inter-arrival time — the
  honest measure, since it captures queuing that per-call timing hides.
- Sample **age** at consumption time recorded per frame; this is the number that actually determines
  perceived latency.

### Optimization strategy

1. Confirm the GPU delegate is active. CPU-delegate inference is several times slower and is the
   single most likely cause of a breach here.
2. Reduce input resolution to the landmarker — detection is robust well below the camera's native
   resolution, and this scales inference cost close to linearly.
3. Reduce `numHands` to 1 when the second hand is not required by any registered gesture.
4. Use the `lite` model variant instead of `full` if landmark quality permits (verify against the
   FR-REC-9 confusion pairs before accepting — a cheaper model that degrades peace/three-finger
   discrimination is a false economy).
5. Drop the sample rate to 24 Hz and lean harder on interpolation (ADR-5). Last resort: it directly
   increases latency.

---

## 7. B-5 — Main-Thread Input Cost

|         | Value              |
| ------- | ------------------ |
| Target  | ≤ 2.0 ms per frame |
| Warning | > 2.5 ms           |
| Failure | > 3.5 ms           |

Covers everything input-related that runs on the main thread: sample receipt, temporal
reconstruction, palm frame derivation, all recognizer evaluation, arbitration, temporal gating,
intent resolution, and raycasting.

Sub-allocation:

| Stage                                   | Budget |
| --------------------------------------- | ------ |
| Sample receipt + buffer swap            | 0.1 ms |
| Temporal reconstruction + palm frame    | 0.3 ms |
| Recognizer evaluation (all, both hands) | 0.6 ms |
| Arbitration + temporal gating           | 0.2 ms |
| Intent resolution                       | 0.1 ms |
| Raycast (amortized — runs at 30 Hz)     | 0.7 ms |

### Measurement

Per-stage brackets in the orchestrator, aggregated at p90 over the 10 s window.

### Optimization strategy

1. Verify recognizers allocate nothing — see B-14. Allocation in a per-frame pure function is the
   most common cause of a breach here.
2. Confirm the raycast set is the explicit interactive-mesh array, never `scene.children`
   (ARCHITECTURE §9.1).
3. Raycast against simplified proxy geometry rather than full-resolution meshes; a car body's
   visible triangle count is irrelevant to whether a finger is pointing at it.
4. Skip recognizer evaluation entirely when tracking confidence is below threshold — there is
   nothing meaningful to recognize.
5. Evaluate the second hand only when a two-hand gesture is registered.

---

## 8. B-6 / B-7 / B-8 — Load Time

| Budget                            | Target  | Warning | Failure | Requirement |
| --------------------------------- | ------- | ------- | ------- | ----------- |
| B-6 Time to first rendered frame  | ≤ 1.2 s | > 1.8 s | > 2.5 s | FR-BOOT-1   |
| B-7 Time to `READY` (cold cache)  | ≤ 4.0 s | > 5.0 s | > 6.5 s | FR-BOOT-5   |
| B-7w Time to `READY` (warm cache) | ≤ 2.0 s | > 2.8 s | > 4.0 s | FR-BOOT-5   |
| B-8 Vehicle spawn-ready           | ≤ 3.0 s | > 4.5 s | > 6.0 s | —           |

Sub-allocation for B-7 (cold), noting that these run **in parallel** (ARCHITECTURE §4.1) — so the
budget is the longest branch, not the sum:

| Branch                              | Budget                              |
| ----------------------------------- | ----------------------------------- |
| MediaPipe WASM fetch + instantiate  | 1.2 s                               |
| `hand_landmarker.task` fetch + load | 1.5 s                               |
| Camera permission + stream start    | 0.8 s (excludes user decision time) |
| First inference (warm-up)           | 0.5 s                               |

B-8 sub-allocation: fetch ≤ 1.2 s, Draco/Meshopt decode ≤ 0.8 s, GPU upload ≤ 0.5 s, part discovery

- validation + normalization + material patching + surface sampling ≤ 0.5 s.

### Measurement

- `PerformanceObserver` on `navigation` and `resource` entries.
- Explicit `performance.mark()` / `performance.measure()` at each lifecycle stage, exported in the
  perf report.
- Cold measured with DevTools cache disabled; warm on second load. **User permission-dialog time is
  excluded** — it is not ours to budget.
- Throttled network profile (Fast 3G) recorded for information but not gated; the spec targets
  desktop.

### Optimization strategy

1. Code-split aggressively (ARCHITECTURE §13.3): the entry chunk must contain only what the
   environment needs.
2. Preload the landmarker model and WASM with `<link rel="preload">` so fetch overlaps parsing.
3. Ensure the vehicle GLTF is Draco- or Meshopt-compressed; uncompressed geometry dominates B-8.
4. Ensure textures are KTX2 — transcoding to a native GPU format is faster than decoding PNG/JPEG
   _and_ uses less memory (B-11), so this optimization pays twice.
5. Warm the landmarker with a synthetic first inference during load rather than on the user's first
   real frame, where the cost is visible as a stall.

---

## 9. B-9 — Draw Calls

|         | Value |
| ------- | ----- |
| Target  | ≤ 120 |
| Warning | > 150 |
| Failure | > 200 |

Sub-allocation:

| Source                                  | Budget                         |
| --------------------------------------- | ------------------------------ |
| Vehicle                                 | 80                             |
| Environment (floor, grid, lightformers) | 12                             |
| Reflection pass                         | 15                             |
| Particles                               | 2 (NFR-PRF-4 — one per system) |
| Shadow pass                             | 8                              |
| Post-processing                         | 8                              |

The vehicle allocation is the uncertain one: a detailed production car GLTF can easily exceed 80
meshes. This is a known risk against OD-1 and is measured the moment a real model exists (T-8.4).

### Measurement

`renderer.info.render.calls`, sampled per frame and reported at p90. Broken down by pass using
`renderer.info.autoReset = false` with manual resets bracketing each pass.

### Optimization strategy

1. Merge static meshes sharing a material — but **never** merge anything a controller must move
   independently (doors, wheels, calipers) or selection must target.
2. Deduplicate materials after load; GLTF exporters routinely emit near-identical materials that
   defeat batching.
3. Confirm shadow casters are restricted to meshes that meaningfully cast — the whole vehicle does
   not need to be in the shadow pass.
4. Exclude the vehicle interior from the reflection pass; it is not visible in a floor reflection.
5. Instance repeated geometry (wheels, calipers) where the model permits it.

---

## 10. B-10 — Triangle Count

|         | Value                      |
| ------- | -------------------------- |
| Target  | ≤ 1.0 M rendered per frame |
| Warning | > 1.5 M                    |
| Failure | > 2.5 M                    |

"Rendered per frame" is the operative phrase: a mesh drawn in the main pass, the shadow pass and the
reflection pass counts three times. This is why the budget is on rendered triangles rather than
scene triangles — the latter systematically understates cost.

Sub-allocation: vehicle 600 K, environment 40 K, reflection pass 300 K (reduced-detail), shadow pass
60 K (casters only).

### Measurement

`renderer.info.render.triangles`. Source geometry audited at load and included in the validation
report (FR-AST-7) so an over-budget asset is identified at import rather than at profiling time.

### Optimization strategy

1. Decimate the source asset. A 2 M-triangle car is not visually distinguishable from a 600 K one at
   a 0.35 m hologram scale (FR-SPC-6) — this is by far the highest-leverage lever available.
2. Use reduced-detail proxies for the shadow and reflection passes.
3. Add distance-based LOD if the camera drift range ever justifies it (currently it does not —
   FR-CAM-1 keeps the camera close).
4. Cull interior geometry that is never visible with doors closed, re-enabling it when a door opens.

---

## 11. B-11 — Texture Memory

|         | Value    |
| ------- | -------- |
| Target  | ≤ 256 MB |
| Warning | > 384 MB |
| Failure | > 512 MB |

Sub-allocation: vehicle textures 160 MB, environment cubemap 24 MB, reflection target 32 MB, post
render targets 32 MB, shadow maps 8 MB.

### Measurement

`renderer.info.memory.textures` reports a **count, not bytes** — insufficient on its own. Byte
accounting comes from a `TextureAccountant` that computes `width × height × bytesPerTexel ×
mipFactor` per texture at upload, keyed by format. Cross-checked against
`performance.measureUserAgentSpecificMemory()` (requires cross-origin isolation) and the Chrome Task
Manager's GPU memory column for periodic manual verification.

### Optimization strategy

1. KTX2/Basis compression (NFR-PRF-5) — typically a 4–6× reduction versus uncompressed RGBA, and it
   stays compressed in GPU memory rather than only on the wire. This is the primary lever.
2. Cap texture dimensions at 2048 for a 0.35 m hologram; 4K albedo maps are indefensible at this
   scale.
3. Pack ORM channels (occlusion/roughness/metalness) into a single texture — three maps become one.
4. Halve the reflection target resolution (also helps B-2).
5. Dispose intermediate textures immediately after the environment cubemap is baked.

---

## 12. B-12 / B-13 / B-14 / B-15 — Memory and Allocation

| Budget                       | Target     | Warning                  | Failure       |
| ---------------------------- | ---------- | ------------------------ | ------------- |
| B-12 JS heap, steady state   | ≤ 250 MB   | > 350 MB                 | > 500 MB      |
| B-13 Heap growth over 10 min | ≤ 1 MB/min | > 3 MB/min               | > 10 MB/min   |
| B-14 Allocation per frame    | 0 B        | any sustained allocation | > 64 KB/frame |
| B-15 GC pause                | ≤ 2 ms     | > 5 ms                   | > 16 ms       |

B-14 and B-15 are the same requirement viewed from two ends: NFR-PRF-2 forbids hot-path allocation
precisely so that NFR-PRF-3's GC pause bound is achievable. A 16 ms GC pause drops a frame outright,
which is why that is the failure threshold.

### Measurement

- **B-12/13:** `performance.memory.usedJSHeapSize` sampled at 1 Hz for trend (Chrome-specific and
  bucketed — adequate for slope detection, not for absolute values); the authoritative figure comes
  from `performance.measureUserAgentSpecificMemory()`. Leak detection is a 10-minute session with a
  linear regression over the sampled heap.
- **B-14:** DevTools **Allocation instrumentation on timeline** over 60 s of steady-state
  interaction. The acceptance criterion is visual and unambiguous: **no allocation bars during
  steady state.** Any recurring bar is a hot-path allocation and must be traced to its call site.
- **B-15:** `PerformanceObserver` on `longtask`, correlated against heap sawtooth. GC pauses are not
  directly observable from JS, so the signal is a long task coinciding with a heap drop.

### Optimization strategy

1. Locate the allocation with the allocation profiler; do not guess. The usual culprits, in
   frequency order: array literals in hot functions, closures created per frame, `new Vector3()` in
   math helpers, string concatenation for telemetry labels, and destructuring that creates
   intermediate objects.
2. Convert to the mechanisms in ARCHITECTURE §13.2 — module-scope scratch objects, output
   parameters, object pools.
3. Verify the worker's transferable buffers are genuinely being recycled rather than reallocated
   (§4.4) — this is a silent 30 Hz allocation if the return path breaks.
4. Check for detached DOM nodes from HUD re-renders, and for Three.js objects removed from the scene
   without `dispose()`.
5. Confirm the `DisposalRegistry` covers every resource; an unregistered render target is a
   multi-megabyte leak per context rebuild.

---

## 13. B-16 — Particle Budget

|         | Value                                             |
| ------- | ------------------------------------------------- |
| Target  | ≤ 10 000 total                                    |
| Warning | > 15 000                                          |
| Failure | > 25 000, **or** more than 1 draw call per system |

| System        | `PERFORMANCE` | `BALANCED` | `HIGH` |
| ------------- | ------------- | ---------- | ------ |
| Ambient field | 800           | 2 000      | 4 000  |
| Spawn system  | 3 200         | 8 000      | 16 000 |

**Hard constraint: zero per-frame CPU cost.** Both systems are static `Points` geometries whose
motion is computed entirely in the vertex shader from `uTime` and `uMaterialize`
(ARCHITECTURE §12.3). A particle system that updates positions on the CPU is an automatic failure
regardless of count — it violates NFR-PRF-4 and B-14 simultaneously.

### Measurement

`renderer.info.render.points`, plus draw call attribution per B-9. CPU cost verified by confirming
the particle systems contribute no measurable time in the orchestrator's per-stage brackets.

### Optimization strategy

1. Reduce count by tier — the cheapest lever and barely perceptible in a fog-heavy scene.
2. Reduce point size before reducing count; overdraw from large soft points costs more than the
   vertex work for more, smaller points.
3. Ensure additive-blended particles do not write depth, and are drawn after opaque geometry.
4. Retire spawn particles from the draw entirely once materialization completes rather than drawing
   a fully transparent system forever.

---

## 14. B-17 — Animation Budget

|         | Value                  |
| ------- | ---------------------- |
| Target  | ≤ 0.5 ms CPU per frame |
| Warning | > 1.0 ms               |
| Failure | > 2.0 ms               |

Structural limits:

| Resource                    | Limit | Rationale                                                           |
| --------------------------- | ----- | ------------------------------------------------------------------- |
| `AnimationMixer` instances  | 1     | One vehicle, one mixer                                              |
| Simultaneous mixer actions  | ≤ 8   | Two doors, steering, incidental clips                               |
| Active GSAP timelines       | ≤ 3   | Spawn, engine staging, one spare                                    |
| Spring/damped channels      | ≤ 48  | 2 doors + 4 wheels + orientation + anchor + float + engine + margin |
| Per-frame tween allocations | 0     | GSAP timelines are built once and advanced (ADR-8), never recreated |

### Measurement

Orchestrator brackets around steps 6–11 of the §6.2 execution order. Channel and timeline counts
asserted at runtime in development builds — exceeding a structural limit throws immediately rather
than degrading quietly.

### Optimization strategy

1. Confirm timelines are created once and advanced, not rebuilt per interaction. A timeline
   constructed on every door open is both an allocation and a CPU cost, and is the most likely
   breach.
2. Deactivate mixer actions at zero weight rather than leaving them running.
3. Skip spring integration for channels within epsilon of their target and at rest — most channels
   are idle most of the time, and this is close to free to implement.
4. Verify springs use the frame-rate-independent formulation (ARCHITECTURE §11.3); a naive
   lerp-per-frame is not just wrong, it is also evaluated unconditionally.

---

## 15. B-18 — Bundle Size

|         | Value                     |
| ------- | ------------------------- |
| Target  | Entry chunk ≤ 300 KB gzip |
| Warning | > 450 KB                  |
| Failure | > 700 KB                  |

| Chunk                                       | Budget (gzip)    | Loading                     |
| ------------------------------------------- | ---------------- | --------------------------- |
| Entry (React, R3F, Three core, environment) | 300 KB           | Eager                       |
| Tracking chunk (MediaPipe JS glue + worker) | 250 KB           | Lazy, parallel              |
| Vehicle chunk (loaders, decoders)           | 150 KB           | Lazy, parallel              |
| MediaPipe WASM                              | not gzip-bounded | Lazy, streaming instantiate |
| `hand_landmarker.task`                      | not gzip-bounded | Lazy, cached                |

Binary model and WASM assets are excluded from the gzip budget because they are neither
JS-parse-bound nor meaningfully compressible; they are governed by B-7 instead.

### Measurement

`rollup-plugin-visualizer` on every production build; sizes asserted in CI against these thresholds
so a dependency added casually cannot silently breach the budget.

### Optimization strategy

1. Import Three.js and Drei by module path, never as a namespace — namespace imports defeat
   tree-shaking and are the most common cause of Three.js bundle bloat.
2. Audit every dependency against NFR "avoid unnecessary dependencies" before adding it; prefer the
   dozen lines of math (ARCHITECTURE §11.3).
3. Verify code splitting actually split — a dynamic import that is also statically imported
   somewhere collapses back into the entry chunk silently.
4. Ensure Leva is excluded from production builds entirely; it is a development tool.

---

## 16. Enforcement

### 16.1 Instrumentation timeline

The probe is built in **Milestone 4**, not Milestone 15. Measuring from the first commit is the
entire point of this document: a budget introduced after the code exists is a report card, whereas a
budget introduced before it is a constraint.

| Milestone | Instrumentation added                                                                |
| --------- | ------------------------------------------------------------------------------------ |
| 4         | `PerfProbe`: frame ring buffer, percentiles, stage brackets, bundle assertions in CI |
| 5         | Render/post stage timing, `renderer.info` sampling, GPU timer queries                |
| 6         | Worker inference timing, sample age, load-time marks                                 |
| 7         | Input pipeline stage brackets                                                        |
| 8         | Asset audit in the validation report (triangles, textures, materials, meshes)        |
| 14        | Budget readouts surfaced in the diagnostics panel                                    |
| 15        | Full 60 s gate verification, allocation profile, leak session                        |

### 16.2 Gate rules

- Every milestone exit checks the budgets **relevant to what that milestone built**, not all 18.
- A **failure** blocks the gate. The remedies are: fix it, or record an explicit waiver in
  `KNOWN_LIMITATIONS.md` with a named reason and an owning follow-up task. Silent breaches are not
  an option.
- A **warning** does not block, but is recorded in `CHANGELOG.md` and must be resolved or waived
  before the next gate. Warnings do not accumulate across milestones.

### 16.3 Reporting

Each gate produces `perf-report.json` — timestamped, tier-tagged, hardware-tagged, with every
measured budget and its status. Reports are retained so regressions are attributable to a specific
milestone rather than discovered as a vague slowdown at the end.

### 16.4 Known measurement caveats

Stated so the numbers are read honestly:

- `performance.memory` is Chrome-specific and bucketed; it is a trend instrument, not an absolute
  one.
- GPU timer queries can return disjoint results under driver contention and must be discarded when
  the disjoint flag is set.
- GC pauses are inferred from long tasks correlated with heap drops, not observed directly.
- Percentiles over a 10 s window at 60 FPS are computed from ~600 samples; p99 from that window is
  6 samples and should be treated as indicative rather than precise.
- All budgets assume the reference hardware. They are not portable claims about arbitrary machines,
  which is what the quality tiers exist to handle.

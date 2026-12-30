# Changelog

Milestone history. Each entry records what was built, what was decided, and any budget warnings
raised or resolved (PERFORMANCE_BUDGET.md §16.2).

---

## Two faults only the deployed site had

- **Quality never adapted.** Frame timing was compiled out of production along with the instrumentation,
  but `QualityController` decides from it. Localhost lowered its quality when slow; the live site could not.
  Frame timing now runs in every build, and the per-stage breakdown is still removed.
- **Hand tracking had 5 seconds to start, download included.** The runtime and model are about 9 MB on a
  first visit. On a slow connection it gave up, fell back to the main thread, which stutters, and left the
  first worker running beside it. It now has 60 seconds, and a failed worker is stopped.

**Mistake worth not repeating.** Every gesture check ran on a build with instrumentation on, from
localhost, with a scripted hand. None of the three matches the live site. Before calling a deployment good,
test the plain `npm run build` output with a camera stream going through the real tracker.

---

## Pinch that works, panels that open, and a fist to put the car away

The first live webcam session: spawning, engine and idle worked well; pinching and moving did not.

**Why the pinch was hard to use**, and what changed:

- Only the first hand seen could hold the car. Either can now.
- The car followed the open hand anyway, so it could not be put down and pinching changed little. It now
  stays where it is until a pinch moves it.
- A pinch with a bent index finger, which is how people pinch, was rejected as a fist.
- Fingertip depth, which MediaPipe guesses, counted fully towards the gap. It now counts for less than half.
- One bad frame dropped the car. A hold now survives 180 ms of looking open and 500 ms of a missing hand.
- Hands were told apart by MediaPipe's left/right label. When the label flickered, the car was dropped; when
  both hands got the same one, the second hand vanished. Hands are now followed by position.

**New:** two open palms open or close the doors, hood and engine cover. A fist held for half a second
dissolves the car and stops the engine.

**Mistake worth not repeating.** Earlier milestones declared doors impossible with this model, and the
documents repeated it as a fact about the asset. The evidence that they could be separated was already in
ASSET_VALIDATION.md. Before writing "the asset cannot", try it and look at a render.

---

## Engine sound and spawn particles

**Sound**, all synthesized (`systems/AudioSystem.ts`): a cue for the spawn, then starter motor, rev and
idle on thumbs-up, heard from where the car is on screen. A button mutes it. Browsers allow no sound until
a click or key press, so the button says "Click for sound" until then; an engine already running joins in
at idle.

**Particles** (`scene/SpawnParticles.tsx`): a cloud spirals into the shape of the car, the surface rises
through it, and a ring leaves with the pulse. One draw call during the spawn, none after. The surface now
starts rising at 450 ms instead of 0, so the particles have a shape to be replaced in.

**Mistake worth not repeating.** The first version drew nothing, with every test passing. React Three Fiber
_copies_ uniforms passed as a JSX prop, so values written to the originals never reach the shader. A uniform
that something outside React writes to needs a material built with `new ShaderMaterial`. The unmounted
`AmbientParticles` has the same fault.

---

## Milestones 15 and 16 — optimization and documentation

**Performance.** 1,344 draw calls to about 40, and 10 FPS to 60 on a laptop with integrated graphics.
Before and after for each change is in [OPTIMIZATION.md](OPTIMIZATION.md); the short version:

- One window material used physical transmission, for which three.js draws every opaque object twice.
- 660 meshes merge into one per part and material at load (`models/mergeByMaterial.ts`).
- The drawing buffer is capped by pixels, not only by pixel ratio (`scene/PixelBudget.tsx`).
- Depth of field and vignette removed; they could only affect the car, not the feed behind it.

`/?gate` runs a scripted 60-second session through the real pipeline and checks each step
(`src/dev/`).

**Gestures, checked against real hands for the first time.** Landmarks from photographs showed what
synthetic fixtures could not:

- A **fist** scored 0.51 as a thumbs-up, against a threshold of 0.6. Thumb length barely differs between
  the two; how far the thumb tip stands from the index knuckle does.
- **Flat open palms were rejected** whenever MediaPipe's palm direction read near zero, which it does
  for some hands held perfectly flat-on. That test is gone.
- **Side-on hands were mis-measured.** Palm width collapses as a hand turns, inflating every ratio, so
  a pinch made side-on needed the fingertips a centimetre apart.

The photographs are now a regression test.

**Tracking faults that would have looked like bad gesture recognition:**

- **Ghost hands.** A hand's presence was set and never cleared. One that left the picture, or was called
  left instead of right for a single frame, stayed frozen in its last pose and could hold the car.
- **Worker timestamps were on a different clock**, so every sample looked as old as the worker's
  start-up time and interpolation between samples never ran.
- A hand's first sample was interpolated from zeros, sweeping it in from the corner.
- The car could jump between two hands of similar confidence. It now stays with the first.

**Placement.** The car's position ignored how the feed is cropped to the window, so it drifted from the
hand at any other window shape, and the scene camera was still drifting as it had in the garage. It now
projects through the actual crop and camera, and is kept inside the frame.

**Also:** a wrist turn no longer stops dead when the pinch is released; the gesture sheet lists only the
three gestures that work; the diagnostics overlay reads whichever hand is gesturing, where it only ever
showed the left; the engine cannot start before the car exists.

**Correction.** The previous entry, and the commit `cb165d5`, claimed the hologram's clock (`uTime`) had
never been driven. It always had been, by `EnvironmentClock`. The duplicate write is removed.

**Documentation.** `GUIDE.md`, `OPTIMIZATION.md` and `ROADMAP.md` written; `GESTURES.md`, `README.md` and
`KNOWN_LIMITATIONS.md` brought up to date; `PROJECT_SPEC.md` and `ARCHITECTURE.md` say which of their
sections the camera-first design replaced.

---

## Camera-first demo — simplified interaction model

The experience changed from a holographic garage to a webcam-first AR demo: the user is the
background, the Agera is composited over them, and the vocabulary is three gestures. No
architecture was deleted — the unused systems are dormant, not removed.

**Presentation.** The webcam feed is now the backdrop (a `<video>` under a transparent WebGL
canvas, `object-fit: cover` so it never stretches, mirrored to behave like a mirror). The garage
floor, studio environment, fog, ambient particles and the shadow pass are gone;
`HologramLighting` replaces a room-scale rig with three shadowless lights. Feed mirroring and
landmark projection are driven from one `INTERACTION_PLANE.mirrorX` constant, because flipping
only one of them would put the hologram on the opposite side of the screen from the hand holding
it.

**The car did not fully materialize — found and measured.** The dissolve compared each fragment's
height against bounds taken from a `Box3` over the whole scene graph, but computed that height
from `position.y`: the raw local vertex attribute of one of 668 meshes, each with its own offset
and rotation. Two different coordinate frames. Meshes whose local origin sat high enough produced
a height above the sweep's maximum reach and their fragments discarded **permanently**, at any
materialize value. Measured at runtime: **294 of 668 meshes — 44% of the car — never rendered.**
Vertices now round-trip through world space into model-root space, and the worst height across all
668 meshes is 1.018 against a reach of 1.10, so every mesh clears. Verified live: `uMaterialize`
reaches 1.0, spawn completes, status `active`.

**Gesture reliability — the cause was the aggregation, not the thresholds.** `openPalm` took the
`min` of five finger extensions, a spread term and a facing term: a seven-way conjunction where
any single weak term dragged the score to zero. One relaxed finger, a slightly tucked thumb or a
few degrees of tilt each independently killed the gesture. Lowering thresholds would not have
helped — a lower `min` is still a `min`. Openness is now the **mean** of the four fingers, so
evidence accumulates instead of a chain breaking at its weakest link, with one hard floor
retained: no finger may be fully curled, which is what still separates an open hand from a fist,
a point or a pinch. The thumb is excluded entirely (most variable measurement, no discriminating
value). Spread is demoted from a gate to a shading term.

**Vocabulary reduced to three, by configuration.** `ACTIVE_GESTURES` lists `openPalm`, `thumbsUp`,
`pinch` and the `wristRoll` channel. Everything else stays implemented, registered and tested but
is never scored, so it cannot win arbitration or suppress a gesture that matters. `point` is
excluded deliberately despite working: it competes with `pinch` on an extended index finger, and
selection is not part of this model. `thumbsUp`'s 0.75 bar existed only because `fist` is one
folded thumb away from it; with `fist` inactive that confusion pair cannot occur, so confirmation
moves to the hold window where it belongs.

**Pinch now grabs.** `HologramAnchorSystem` gained the manipulation the evaluator was always built
for — it reads the wrist-roll **channel**, which never competes for the active slot, so rolling
the wrist cannot knock the pinch out of arbitration. Engage/release hysteresis stops the grab
chattering at the threshold; the ±π `atan2` wrap is discarded rather than spinning the car a full
turn; and the roll reference resets on release so re-grabbing does not snap through the angle
accumulated while the hand was free. Six unit tests cover exactly those failure modes.

**The hologram no longer swings around the hand.** The offset followed the palm normal, so the car
arced around the hand as the wrist turned and holding it still required a precise pose. It is now
a fixed offset — up and slightly toward the viewer — and wrist roll turns the car during a grab,
which is where rotation belongs.

**Also fixed:** a `VideoFrame` leaked on any inference failure (`close()` ran at the end of the
loop body, not in a `finally`), which Chromium reports as "a VideoFrame was garbage collected
without being closed" and which stalls the decoder pipeline.

**Not addressed:** B-9 draw calls are unchanged at 1,344. Removing the environment saved 11 —
the cost is 668 meshes drawn twice, and the fix is material-based mesh merging at adaptation time.

---

## Worker transfer audit — first run with a live camera stream

Opening the camera reached the next failure: `Failed to execute 'postMessage' on 'Worker': Value at
index 0 does not have a transferable type`. Five defects, all on the worker path, none of which
could surface until frames actually flowed. The worker-first architecture is intact and now
genuinely works — it had never once run.

**1. `MediaStreamTrack` is not transferable.** `bind()` posted
`postMessage({ type:'bind', track }, [track])`. Index 0 was the track. Reproduced exactly, in
isolation, before changing anything: transferring a track raises that precise `DataCloneError`,
while `ReadableStream`, `VideoFrame` and `ArrayBuffer` all transfer cleanly. Transferable
`MediaStreamTrack` is flagged/origin-trial only, so **no message shape moves a track** — the fix
is not a different transfer list but a different object. `MediaStreamTrackProcessor` is now
constructed on the main thread and only its `readable` is transferred; verified end to end, real
`VideoFrame`s arrive in the worker. Inference still happens entirely in the worker.

**2. The capability gate checked the wrong things.** It required `OffscreenCanvas`, which this path
has never used, and would have rejected worker inference on a fully capable browser. It now checks
what is actually needed — `MediaStreamTrackProcessor`, and transferable streams _probed_ with
`structuredClone(s, { transfer: [s] })` rather than assumed — and names whatever is missing, so a
fallback is an informed decision instead of a shrug.

**3. `detectForVideo` was rejecting every frame, silently.** MediaPipe requires a strictly
increasing timestamp and `performance.now()` repeats within a millisecond on a fast stream. The
result was **zero samples with no error at all**, because of defect 4.

**4. `void loop()` swallowed every failure in the frame loop.** A throw became an unhandled
rejection: the stream stopped and the source looked like it had initialized fine and then gone
quiet — indistinguishable from the user leaving the frame. `loop` now wraps `pump` and reports the
reason for every exit, including a clean end of stream. This is what made defect 3 invisible.

**5. Worker errors after `init` vanished.** The message handler routed them to a `reject` that had
already settled. Post-init failures now raise a degraded fault.

**Also fixed, found while verifying the flow:**

- **Retry after a camera denial reopened the camera but never started tracking.** The fault's
  recovery action called `CameraService.start()`, which acquires a stream and nothing more — so a
  user who denied permission, granted it and pressed Retry got a live camera and no hand tracking.
  Recovery now runs `TrackingRuntime.start()`, the whole sequence. `start()` tears down any
  previous attempt first, since it is now reachable twice and would otherwise leave a second worker
  running and a second `PerceptionSystem` registered with the orchestrator.
- **A successful retry did not retract the failure it was retrying.** `TRACKING_UNAVAILABLE` stayed
  in the HUD while tracking was demonstrably running. Success now clears it, and clears
  `TRACKING_WORKER_FAILED` only when the worker actually won.
- **The `recycle` protocol existed on one side only.** The main thread transferred sample buffers
  back; the worker had no handler, so it allocated two `Float32Array`s per frame forever and the
  message was ignored. The worker half now exists, with buffers zeroed on reuse.
- The developer overlay now names the live path — `WORKER` or `MAIN_THREAD_FALLBACK` — because a
  silent downgrade is exactly what must never look like success.
- `ARCHITECTURE.md`'s dataflow diagram said "transferable Float32Array". A typed-array **view** is
  not transferable; its `buffer` is. Corrected, since that is the same confusion behind defect 1.

**Measured:** worker inference runs at **25.7 Hz** against **13.3 Hz** for the main-thread
fallback on the same stream — the fallback shares the render thread, which is the whole reason
worker-first exists. Verified in dev and in the production build.

The transfer rules are now written down in `src/perception/README.md` so this class of bug cannot
recur.

---

## Runtime integration audit — first end-to-end run

The first time the application was launched rather than tested, it failed at startup. The audit
that followed found four defects, of which only the first had been reported. No feature work and
no optimization was done; every change below exists to make what was already built actually run.

**1. MediaPipe could not load in dev — `Failed to load url /mediapipe/wasm/vision_wasm_internal.js`.**
`HandLandmarker` loads its wasm runtime with a runtime `import()` of `<wasmPath>/…`. Vite's
dependency optimizer pre-bundled the package, which made that import visible to dev import
analysis; the server appended its `?import` marker and refused, because `public/` is deliberately
outside the module graph. `npm run build` had always succeeded — Rollup leaves a fully dynamic
specifier alone — which is why the failure was dev-only. Fixed with
`optimizeDeps.exclude: ['@mediapipe/tasks-vision']`.

**2. The service container was disposed at startup under StrictMode.** `ServicesProvider` created
the container with `useRef` during render but disposed it in an effect cleanup. StrictMode runs
setup → cleanup → setup on the same instance and refs survive, so the one container was created
once and disposed once: metric providers unregistered, the frame orchestrator stopped, the
disposal registry closed. This presented as "No metric providers registered" and a blank FPS
readout. Creation and disposal are now symmetric inside one effect.

**3. Every vehicle material failed to compile** — `'uDissolveMinY' : undeclared identifier`,
reported by the GPU as `useProgram: program not valid`. The vertex body used two uniforms the
vertex header never declared; GLSL compiles each stage independently, so a uniform declared only
in the fragment header does not exist in the vertex stage. Declarations added, and the **AV-3
guard was strengthened**: it compared whole shaders before and after, so it could not see a single
failed anchor while the other replace in the same stage still changed the string — precisely the
half-applied case that produced this error. Each of the four injection points is now checked and
named individually.

**4. The worker tracking path had never worked, and failed silently.** `TrackingRuntime`
fell back to the main thread with the cause discarded (`post({type:'error'})` carried no reason),
so a permanent failure was indistinguishable from a one-off. The underlying problem was the same
`?import` rewrite as defect 1, but `optimizeDeps.exclude` cannot reach it — that governs the
_main_ graph's pre-bundling. Resolving it required establishing three constraints by reading
MediaPipe's and Vite's actual behaviour rather than guessing:

- MediaPipe bootstraps its wasm runtime through `document.createElement('script')` or
  `importScripts`. A module worker has neither, and fails with "ModuleFactory not set" however the
  bundle is routed in — so the worker must be **classic**.
- Vite rewrites every ES import of the package. A literal `/public` specifier is rejected by the
  worker bundler; a variable one escapes it but is wrapped in `__vite__injectQuery(spec, 'import')`,
  which re-appends `?import` at run time. `@vite-ignore` suppresses resolution, not that wrapper.
  `importScripts` is the one form Vite never analyzes.
- A classic worker cannot contain module syntax, and Vite dev serves worker files as ES modules
  regardless of `worker.format`. So the worker had to emit **no import statements at all** — it now
  receives its configuration in the `init` message instead of importing `tracking.config`, and
  references types with inline `import(...)` annotations, which are erased without making the file
  a module.

The worker now reaches `ready` in ~320 ms in dev and in the production build, loading the real
model with the GPU delegate. Worker failures now report their cause and `cause` chain.

**Also corrected:** the vendored MediaPipe runtime had been reformatted by `prettier --write .`,
inflating the wasm glue from 323 KB to 365 KB. `public/mediapipe` is now in `.prettierignore`, and
`npm run vendor:mediapipe` (also wired to `postinstall`) re-copies the runtime from `node_modules`
so a dependency bump cannot leave the vendored copies stale.

**Budget finding, reported not fixed:** with the vehicle rendering, **B-9 draw calls measure 1,355
against a failure threshold of 200**. The cause is the asset's 660 meshes drawn across the main,
reflection and shadow passes; the fix is material-based mesh merging at adaptation time, which is
Milestone 15 work. See KNOWN_LIMITATIONS.md.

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

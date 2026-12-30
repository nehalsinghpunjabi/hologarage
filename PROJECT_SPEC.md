# HoloGarage — Project Specification

| Field      | Value                         |
| ---------- | ----------------------------- |
| Product    | HoloGarage                    |
| Document   | PROJECT_SPEC.md (Milestone 1) |
| Status     | Draft — awaiting approval     |
| Version    | 0.1.0                         |
| Date       | 2026-07-29                    |
| Supersedes | —                             |

> **Superseded in part.** This is the original specification, kept as the record of what was asked for.
> The product became camera-first: the webcam is the background, there is no garage, and three gestures
> are active. That replaces FR-TRK-6, FR-CAM-1/2/4/5 and NFR-VIS-2/4, and leaves selection, doors and
> audio unbuilt or dormant. [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) lists every requirement that is
> not met.

This document defines **what** HoloGarage is and **why** each behaviour is required. It does not
define module structure, ownership, or data flow — that is `ARCHITECTURE.md` (Milestone 2). Every
requirement here carries a stable ID so later milestones and code can cite it.

---

## 1. Product Summary

HoloGarage is a browser-only, real-time application in which a user manipulates a holographic
hypercar using nothing but their bare hands in front of a webcam. A hand is detected, an open palm
summons the vehicle, and from that point the vehicle is inspected, rotated, opened, started and
spun entirely through gesture.

The experience target is _cinematic tooling_ — the feeling of a Stark-style holotable — not a tech
demo. Perceived quality is dominated by three things, in this order:

1. **Motion quality.** Nothing snaps. Every value the user can perceive is interpolated.
2. **Gesture reliability.** A gesture that fires when unintended is worse than one that fires late.
3. **Render quality.** Bloom, reflections, fog and tone mapping doing quiet work, not shouting.

There is no backend, no account, no persistence beyond the session, and no network traffic after
initial asset load.

---

## 2. Goals

| ID  | Goal                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------ |
| G-1 | A user with a webcam and a modern Chromium browser can operate the entire experience without touching keyboard or mouse. |
| G-2 | Sustained 60 FPS render on the reference hardware (§8) with hand tracking active.                                        |
| G-3 | Gesture recognition that feels deliberate: high precision, tolerant latency.                                             |
| G-4 | A vehicle-agnostic pipeline — any GLTF meeting the §9 contract works with zero code change.                              |
| G-5 | Documentation sufficient for a beginner to understand and extend every subsystem.                                        |
| G-6 | All webcam data stays on-device. No frame, landmark, or derived datum leaves the browser.                                |

## 3. Non-Goals

| ID   | Non-goal                                         | Rationale                                                                                                                      |
| ---- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| NG-1 | Mobile / touch support                           | Hand tracking needs a front-facing camera at desk distance and a GPU budget mobile cannot meet at 60 FPS with post-processing. |
| NG-2 | WebXR / headset support                          | Different input model entirely; would fork the gesture layer. Revisit post-1.0.                                                |
| NG-3 | Multi-user / networked sessions                  | No backend by design.                                                                                                          |
| NG-4 | Driving, physics simulation, or vehicle dynamics | The vehicle is an inspectable hologram, not a drivable car.                                                                    |
| NG-5 | Persistence across reloads                       | Session-scoped state only.                                                                                                     |
| NG-6 | Firefox / Safari as launch targets               | See §5. Graceful failure required, support is not.                                                                             |

---

## 4. User & Usage Context

A single user seated at a desk, 40–90 cm from a laptop or external webcam, one or both hands raised
into frame at roughly chest height. Ambient indoor lighting. The user has never used the app before
and receives no instruction beyond the on-screen cheat sheet.

Design consequences:

- **FR-CTX-1** — The app must be usable within 10 seconds of first load with no tutorial.
- **FR-CTX-2** — Arms tire quickly. No gesture may require being held for more than 1.5 s to fire.
- **FR-CTX-3** — Hands leave frame constantly and accidentally. Loss of tracking must be a _pause_,
  never a reset of vehicle state.

---

## 5. Platform Requirements

| ID        | Requirement                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| NFR-PLT-1 | Chromium ≥ 120 (Chrome, Edge) is the supported target.                                                                                                       |
| NFR-PLT-2 | Requires WebGL2, WebAssembly (with SIMD), `getUserMedia`, and Web Audio.                                                                                     |
| NFR-PLT-3 | Must run in a secure context (`https://` or `http://localhost`). A non-secure origin must produce an explicit, human-readable error, never a silent failure. |
| NFR-PLT-4 | On an unsupported browser or missing capability, the app renders a diagnostic panel naming the specific missing capability. It must not white-screen.        |
| NFR-PLT-5 | GPU acceleration is assumed. If the WebGL context reports a software renderer, the app warns and drops to the reduced quality tier (§8.3).                   |

---

## 6. Spatial & Units Model

This section exists because "float 15–20 cm above the palm" is only meaningful if the app has a
metric frame of reference. It is the single most load-bearing decision in the spec.

### 6.1 The problem

The classic MediaPipe Hands solution outputs landmarks in **normalized image space** — `x` and `y`
in `[0,1]`, and a `z` that is _relative depth_ against the wrist in unspecified units that scale
with image width. A distance in that space has no fixed relationship to centimetres, and it changes
as the user moves toward or away from the camera. Building the hologram offset on those values
would mean the "15 cm" gap visibly grows and shrinks as the user leans.

### 6.2 The resolution

**FR-SPC-1** — HoloGarage uses the MediaPipe **Tasks Vision `HandLandmarker`**, which is the
maintained successor to the deprecated `@mediapipe/hands` solution. It emits the identical 21-point
hand topology, and additionally emits `worldLandmarks`: coordinates in **metres**, origin at the
hand's approximate geometric centre. This is the same MediaPipe Hands model family and the same
landmark semantics — it is not a different tracking technology.

**FR-SPC-2** — One HoloGarage world unit equals **one metre**.

**FR-SPC-3** — Hand _position_ in the scene derives from normalized image landmarks projected onto
a virtual interaction plane in front of the camera. Hand _scale and pose_ derive from
`worldLandmarks`. Position needs screen-anchored stability; scale needs metric truth. Mixing the two
sources deliberately gets both.

**FR-SPC-4** — Metric hand size is measured as the **palm span**: the distance between the index
MCP (landmark 5) and the pinky MCP (landmark 17) in `worldLandmarks`. This pair is chosen because
both points are rigid relative to each other regardless of finger articulation, so the measurement
does not fluctuate as the user opens or closes their hand.

**FR-SPC-5** — The hologram floats **0.15–0.20 m** above the palm centre along the palm normal,
resolved in metres via FR-SPC-4. Default 0.175 m, configurable.

**FR-SPC-6** — The vehicle is uniformly scaled so its longest bounding-box axis measures **0.35 m**
by default (a table-top hologram), regardless of the source model's authored scale. This is what
makes G-4 achievable: a GLTF authored in centimetres and one authored in metres both land correctly.

### 6.3 Palm frame

**FR-SPC-7** — A right-handed orthonormal _palm frame_ is derived each frame from landmarks 0
(wrist), 5 (index MCP) and 17 (pinky MCP). Its origin is the palm centroid; its normal is the palm
normal, sign-corrected by handedness so that the normal always points away from the back of the
hand. The hologram anchors to this frame, which is why it stays above the palm as the wrist rolls
rather than above an arbitrary screen point.

---

## 7. Functional Requirements

### 7.1 Session boot

| ID        | Requirement                                                                                                                       |
| --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| FR-BOOT-1 | On load, the 3D environment renders immediately — before camera permission is requested. The user never faces a blank screen.     |
| FR-BOOT-2 | Camera permission is requested explicitly, with on-screen copy stating that video never leaves the device.                        |
| FR-BOOT-3 | Permission denial is a recoverable state with a retry affordance, not a dead end.                                                 |
| FR-BOOT-4 | The tracking model loads asynchronously; the HUD reports `INITIALIZING → READY` and the environment stays interactive throughout. |
| FR-BOOT-5 | Time from load to `READY` on the reference machine: ≤ 4 s (cold), ≤ 2 s (warm cache).                                             |

### 7.2 Hand tracking

| ID       | Requirement                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-TRK-1 | Track up to 2 hands with handedness classification.                                                                                                                                              |
| FR-TRK-2 | Tracking runs at a target 30 Hz, decoupled from the 60 Hz render loop. Render never blocks on inference.                                                                                         |
| FR-TRK-3 | Landmark data is temporally smoothed before any consumer sees it. Raw landmarks are never consumed directly by scene code.                                                                       |
| FR-TRK-4 | Loss of a hand triggers a **grace period** (default 500 ms) during which state is retained and the hologram eases to a neutral hover, rather than vanishing.                                     |
| FR-TRK-5 | Tracking confidence is surfaced to the HUD as a discrete status, not a raw number.                                                                                                               |
| FR-TRK-6 | The webcam feed is not displayed as a full-screen background. At most a small, dimmed diagnostic inset, toggleable, off by default — the fiction is a hologram in a garage, not a webcam filter. |

### 7.3 Gesture vocabulary

Full recognition semantics, thresholds and debounce policy are specified in §10.

| ID        | Gesture                         | Action                             |
| --------- | ------------------------------- | ---------------------------------- |
| FR-GST-1  | Open palm                       | Spawn hologram (§7.4)              |
| FR-GST-2  | Pinch                           | Grab the currently selected object |
| FR-GST-3  | Hand translation while pinching | Move the grabbed object            |
| FR-GST-4  | Wrist rotation                  | Rotate the vehicle                 |
| FR-GST-5  | Closed fist                     | Close all doors                    |
| FR-GST-6  | Peace sign                      | Open passenger door                |
| FR-GST-7  | Three fingers                   | Open driver door                   |
| FR-GST-8  | Thumbs up                       | Start engine                       |
| FR-GST-9  | Index finger extended           | Point / select                     |
| FR-GST-10 | Pinch + wheel selected          | Spin wheel                         |
| FR-GST-11 | Pinch + door selected           | Continuously control door angle    |
| FR-GST-12 | Pinch + body selected           | Rotate vehicle                     |
| FR-GST-13 | _(Future)_ Two-hand pinch       | Scale vehicle                      |

**FR-GST-14** — Adding a gesture must require authoring one recognizer and one registry entry. No
edits to scene, render, or interaction code. This is a hard extensibility requirement, not a
preference.

**FR-GST-15** — Pinch is _modal_: its effect is determined by what is selected (FR-GST-10/11/12).
The pinch recognizer itself has no knowledge of vehicle parts.

### 7.4 Hologram spawn sequence

**FR-SPN-1** — The vehicle never simply appears. Spawn is a directed ~1.0 s sequence:

| Phase     | Window        | Behaviour                                                                          |
| --------- | ------------- | ---------------------------------------------------------------------------------- |
| Gather    | 0 – 250 ms    | Holographic particles converge from a dispersed cloud toward the spawn point.      |
| Spiral    | 250 – 450 ms  | Particles orbit inward on a decaying spiral, tightening to the vehicle silhouette. |
| Wireframe | 450 – 700 ms  | Edge geometry resolves, sweeping bottom-to-top.                                    |
| Fill      | 700 – 900 ms  | Wireframe fills into translucent holographic surfaces.                             |
| Solidify  | 900 – 1000 ms | Surfaces reach full opacity; a blue energy pulse expands outward from the chassis. |
| Settle    | 1000 ms+      | Vehicle eases into the idle floating state and remains there.                      |

**FR-SPN-2** — A soft boot sound is triggered at phase start and completes with the pulse.

**FR-SPN-3** — The sequence is time-driven and interruption-safe: losing hand tracking mid-spawn
must not leave the vehicle in a partially-materialized state. It completes, then applies FR-TRK-4.

**FR-SPN-4** — Re-triggering an open palm while the vehicle already exists does **not** re-spawn it.
Spawn is once per session unless explicitly dismissed.

**FR-SPN-5** — Idle state is a continuous, low-amplitude vertical float with a slow period —
perceptible as "alive" but never as bobbing.

### 7.5 Object selection

| ID       | Requirement                                                                                                                        |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| FR-SEL-1 | Pointing (FR-GST-9) casts a ray from the index fingertip along the finger direction.                                               |
| FR-SEL-2 | Only vehicle parts declared interactive in the model contract (§9) are ray targets.                                                |
| FR-SEL-3 | Hovered parts receive a soft emissive glow.                                                                                        |
| FR-SEL-4 | Selected parts receive a distinct holographic outline plus a HUD label naming the part.                                            |
| FR-SEL-5 | Hover response is perceptually immediate: ≤ 100 ms from ray intersection to visible glow.                                          |
| FR-SEL-6 | Selection persists when pointing stops, so the user can point, then pinch. Requiring both simultaneously is ergonomically hostile. |
| FR-SEL-7 | Selection is cleared by pointing at empty space for a sustained interval, or by fist (FR-GST-5).                                   |

### 7.6 Doors

| ID       | Requirement                                                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-DOR-1 | Doors open to **72°** by default, per-door configurable.                                                                                                                 |
| FR-DOR-2 | Opening and closing both ease in and out. No linear motion, no abrupt stop at the limit.                                                                                 |
| FR-DOR-3 | If the model supplies door animation clips, they are used. If not, doors animate procedurally about a derived hinge axis. Behaviour is identical to the user either way. |
| FR-DOR-4 | Under FR-GST-11 the door angle tracks hand movement continuously and is clamped to `[0°, 72°]`; on release it settles to the nearer of fully open or fully closed.       |
| FR-DOR-5 | Doors are independently stateful. Opening one never implies anything about the other.                                                                                    |

### 7.7 Engine

| ID       | Requirement                                                                                                                                                     |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-ENG-1 | Thumbs up (FR-GST-8) starts the engine. Engine state persists for the session.                                                                                  |
| FR-ENG-2 | Start applies, in a short staged sequence: headlights, brake lights, dashboard glow, exhaust glow. Not all at once.                                             |
| FR-ENG-3 | A continuous idle engine sound plays while running.                                                                                                             |
| FR-ENG-4 | A subtle idle vibration is applied to the vehicle — sub-millimetre amplitude, irregular period. It must read as engine presence, never as a rendering artefact. |
| FR-ENG-5 | Engine start is a no-op if already running.                                                                                                                     |
| FR-ENG-6 | Emissive materials are driven from a single engine intensity value so lights, dash and exhaust remain visually coherent.                                        |

### 7.8 Wheels

| ID       | Requirement                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------ |
| FR-WHL-1 | Wheel interaction requires the engine to be running (FR-ENG-1).                                              |
| FR-WHL-2 | Point at a wheel → highlight (per FR-SEL-3).                                                                 |
| FR-WHL-3 | Pinch + drag drives wheel angular velocity from hand movement magnitude and direction.                       |
| FR-WHL-4 | On release, the wheel decelerates under simulated inertia and friction to rest. It does not stop on release. |
| FR-WHL-5 | Each of the four wheels is independently stateful.                                                           |
| FR-WHL-6 | Brake calipers, if present in the model, remain fixed while the wheel rotates.                               |

### 7.9 Camera & environment

| ID       | Requirement                                                                                                                                     |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-CAM-1 | The camera performs a slow, continuous cinematic drift. Amplitude is small enough that a still screenshot looks composed.                       |
| FR-CAM-2 | Depth of field, bloom and filmic tone mapping are always active.                                                                                |
| FR-CAM-3 | No gesture drives the camera directly. The user rotates the _vehicle_, never the camera — this keeps the mental model "I am holding an object". |
| FR-CAM-4 | Environment: dark garage, blue-dominant holographic key lighting, reflective floor, grid floor, volumetric fog, ambient floating particles.     |
| FR-CAM-5 | Reflections must show the vehicle and its emissive lights on the floor.                                                                         |

### 7.10 HUD

| ID       | Requirement                                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| FR-HUD-1 | Top-left panel: FPS, tracking status, current gesture, selected object.                                                      |
| FR-HUD-2 | Bottom: gesture cheat sheet, always visible, compact.                                                                        |
| FR-HUD-3 | The HUD is DOM-overlaid, not rendered in 3D — text stays crisp and costs no GPU time.                                        |
| FR-HUD-4 | HUD updates are throttled to ~10 Hz. React must not re-render at 60 Hz for a frame counter.                                  |
| FR-HUD-5 | The HUD never occludes the vehicle's central region.                                                                         |
| FR-HUD-6 | Visual language: thin strokes, monospace numerics, restrained blue, generous negative space. No skeuomorphic sci-fi clutter. |

### 7.11 Audio

| ID       | Requirement                                                                                                                                                                                                                                                                                  |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-AUD-1 | Audio initializes only after a user gesture, per browser autoplay policy.                                                                                                                                                                                                                    |
| FR-AUD-2 | Required cues: hologram boot, energy pulse, engine idle loop, door open/close, selection tick.                                                                                                                                                                                               |
| FR-AUD-3 | Engine idle is **procedurally synthesized** via Web Audio (oscillator bank + filtered noise + LFO). This is a real implementation, not a stand-in, and removes the dependency on an unlicensed engine recording. Sample-based playback remains supported if audio assets are supplied later. |
| FR-AUD-4 | A global mute control is always reachable.                                                                                                                                                                                                                                                   |
| FR-AUD-5 | All audio is spatially neutral except the engine, which is positioned at the vehicle.                                                                                                                                                                                                        |

---

## 8. Performance

### 8.1 Reference hardware

Discrete or modern integrated GPU, 4-core CPU, 1920×1080 display, 720p webcam. This is the machine
against which every budget below is verified.

### 8.2 Frame budget

Target 60 FPS → **16.6 ms** per frame.

| Stage                                  | Budget   |
| -------------------------------------- | -------- |
| Scene render                           | ≤ 8.0 ms |
| Post-processing (bloom, DoF, tone map) | ≤ 4.0 ms |
| Gesture pipeline (amortized)           | ≤ 2.0 ms |
| Application logic                      | ≤ 1.0 ms |
| Headroom                               | ≥ 1.6 ms |

| ID        | Requirement                                                                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------- |
| NFR-PRF-1 | Hand inference runs at 30 Hz and must never stall the render loop.                                          |
| NFR-PRF-2 | Zero allocation in the per-frame hot path. Vectors, quaternions and matrices are pre-allocated and mutated. |
| NFR-PRF-3 | No sustained GC pause exceeding 5 ms during steady-state operation.                                         |
| NFR-PRF-4 | Particle systems use instanced or point geometry. One draw call per system.                                 |
| NFR-PRF-5 | Textures are compressed (KTX2/Basis) where the source asset permits.                                        |
| NFR-PRF-6 | Model and tracking assets load lazily and in parallel.                                                      |
| NFR-PRF-7 | Shadow maps are sized to need, not to a round number. Only lights that must cast shadows do.                |

### 8.3 Quality tiers

**NFR-PRF-8** — Three tiers (`HIGH` / `BALANCED` / `PERFORMANCE`) vary post-processing, shadow
resolution, particle count and pixel ratio. Tier is user-selectable and auto-demotes if the frame
time exceeds budget for a sustained window. Auto-demotion never oscillates: demotion is
hysteretic and promotion requires sustained headroom.

---

## 9. Vehicle Asset Contract

HoloGarage does not ship a Koenigsegg Agera model. Koenigsegg vehicle designs and any commercial
3D asset of them are protected; **no such asset will be fabricated, generated, or bundled.** The
loader is instead specified against a contract, so a licensed model dropped into the asset folder
works immediately.

Expected drop location: `C:\Scripts\Koeniggsegg\` (the folder already present in the workspace),
copied into the project's public asset directory at setup time.

### 9.1 Format

| ID       | Requirement                                                                                                                         |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| FR-AST-1 | Format: `.glb` or `.gltf` + resources. Draco and Meshopt compression supported.                                                     |
| FR-AST-2 | PBR metallic-roughness materials.                                                                                                   |
| FR-AST-3 | Y-up, right-handed, -Z forward (glTF standard). Non-conforming orientation is corrected by configuration, not by editing the model. |
| FR-AST-4 | Authored scale is irrelevant — the model is normalized per FR-SPC-6.                                                                |

### 9.2 Expected parts

Resolved by name pattern, case-insensitive, configurable. Missing optional parts degrade the
corresponding feature gracefully and are reported in the console, never thrown.

| Part                      | Required | Notes                                 |
| ------------------------- | -------- | ------------------------------------- |
| Body / chassis            | Yes      | Selection target for vehicle rotation |
| Driver door               | No       | Enables FR-DOR-* for that side        |
| Passenger door            | No       | Enables FR-DOR-* for that side        |
| Steering wheel            | No       | Rotates with engine-on flourish       |
| Wheels ×4                 | No       | Enables FR-WHL-*                      |
| Brake calipers ×4         | No       | Held fixed per FR-WHL-6               |
| Headlights / brake lights | No       | Emissive targets for FR-ENG-2         |
| Exhaust                   | No       | Emissive target for FR-ENG-2          |

**FR-AST-5** — Hinge axes for doors are derived from part bounding geometry when no explicit pivot
or animation clip exists, and are overridable per model in configuration.

**FR-AST-6** — If the model contains animation clips matching known names (door open/close), they
take precedence over procedural animation.

**FR-AST-7** — Startup validates the loaded model against this contract and emits a structured
report of what was found, what was matched, and what will be degraded.

### 9.3 Environment lighting

**FR-AST-8** — The environment is lit by an in-engine studio rig of area lightformers rendered to a
cubemap, not by a bundled `.hdr` file. This is a complete, real implementation with no external
asset dependency and no CDN fetch, and it gives direct authored control over the blue holographic
key light that a generic HDRI would not. Loading a user-supplied `.hdr` remains supported.

---

## 10. Gesture Recognition Specification

### 10.1 Principles

| ID       | Requirement                                                                                                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-REC-1 | Recognition is **precision-favouring**. A missed gesture costs a retry; a false positive destroys trust in the whole interface.                                                                   |
| FR-REC-2 | Every recognizer emits a confidence in `[0,1]`, never a bare boolean.                                                                                                                             |
| FR-REC-3 | Recognizers are pure functions of a smoothed hand frame. No internal mutable state, so they are trivially testable.                                                                               |
| FR-REC-4 | Temporal stability is applied uniformly _outside_ the recognizers: a gesture must hold above its threshold for a sustained window before firing.                                                  |
| FR-REC-5 | Recognizers are scale-invariant — all distances are normalized against palm span (FR-SPC-4), so recognition does not change as the user moves nearer or further from the camera.                  |
| FR-REC-6 | Exactly one discrete gesture is active per hand at a time; the highest-confidence candidate above threshold wins.                                                                                 |
| FR-REC-7 | Discrete gestures (spawn, doors, engine) are **edge-triggered** — they fire once on entry. Continuous gestures (pinch drag, wrist rotate) are **level-driven** — they act every frame while held. |

### 10.2 Parameters

Initial values, tuned empirically in Milestone 7. Every value is configuration, not a literal in
recognizer code.

| Parameter                      | Default         | Purpose                                                                      |
| ------------------------------ | --------------- | ---------------------------------------------------------------------------- |
| Detection confidence threshold | 0.70            | Minimum to consider a gesture                                                |
| Activation hold window         | 200 ms          | Sustained time above threshold before firing                                 |
| Release hysteresis             | 0.55            | Lower threshold to _stop_ a held gesture, preventing flicker at the boundary |
| Re-trigger cooldown            | 600 ms          | Blocks the same discrete gesture repeating                                   |
| Landmark smoothing             | One Euro filter | Low latency when moving, heavy smoothing when still                          |
| Tracking loss grace            | 500 ms          | Per FR-TRK-4                                                                 |

**FR-REC-8** — Landmark smoothing uses a One Euro filter rather than a fixed low-pass or moving
average. A fixed filter forces a choice between jitter at rest and lag in motion; the One Euro
filter adapts its cutoff to speed and avoids that trade-off entirely. This directly serves the
"no jitter, no snapping, cinematic" requirement.

### 10.3 Recognition definitions

Landmark indices follow the MediaPipe hand topology: 0 wrist; 1–4 thumb; 5–8 index; 9–12 middle;
13–16 ring; 17–20 pinky (each group ordered base → tip).

| Gesture        | Definition                                                                                                                               |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Open palm      | All five fingers extended; inter-fingertip spread above threshold; palm normal facing camera.                                            |
| Pinch          | Thumb tip to index tip distance below threshold, normalized by palm span. Continuous — pinch _strength_ is reported, not just a boolean. |
| Fist           | All four fingers curled; thumb folded across or beside; overall hand extent minimal.                                                     |
| Peace          | Index and middle extended and separated; ring and pinky curled.                                                                          |
| Three fingers  | Index, middle and ring extended; pinky curled.                                                                                           |
| Thumbs up      | Thumb extended and pointing against gravity in image space; all four fingers curled.                                                     |
| Point          | Index extended; middle, ring and pinky curled; thumb unconstrained (users point with thumb both in and out).                             |
| Wrist rotation | Roll angle of the palm frame (§6.3) about its forward axis, tracked continuously as a delta.                                             |

**FR-REC-9** — Peace and three-finger differ by a single finger, and fist and thumbs-up differ by
one. These pairs are the primary confusion risk in the vocabulary; their recognizers must be
mutually exclusive by construction, and FR-REC-6 arbitration must be verified specifically against
these pairs during Milestone 7.

---

## 11. Interaction States

```mermaid
stateDiagram-v2
    [*] --> Booting
    Booting --> PermissionDenied: camera refused
    PermissionDenied --> Booting: retry
    Booting --> AwaitingHand: tracking ready
    AwaitingHand --> HandTracked: hand detected
    HandTracked --> AwaitingHand: hand lost > grace
    HandTracked --> Spawning: open palm
    Spawning --> Active: sequence complete
    Active --> Active: doors / engine / wheels / rotate
    Active --> Dormant: hand lost > grace
    Dormant --> Active: hand re-acquired
```

**FR-STA-1** — `Dormant` retains all vehicle state — doors, engine, wheel velocities, selection.
Re-acquiring a hand resumes exactly where the user left off (FR-CTX-3).

**FR-STA-2** — `Active` is a composite state: door, engine, wheel and selection states are
orthogonal and evolve independently.

---

## 12. Visual Quality Bar

| ID        | Requirement                                                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-VIS-1 | Bloom must bloom emissives and specular highlights only. A bloom that hazes the whole frame is a failure.                                           |
| NFR-VIS-2 | Fog is depth-graded and must not flatten the vehicle silhouette.                                                                                    |
| NFR-VIS-3 | The holographic material reads as _volume with structure_ — fresnel rim, subtle scanlines, depth-aware transparency — not as flat additive blue.    |
| NFR-VIS-4 | Floor reflections are blurred with distance. Mirror-sharp reflections read as cheap.                                                                |
| NFR-VIS-5 | Filmic tone mapping (ACES). No clipped highlights on emissive surfaces.                                                                             |
| NFR-VIS-6 | Colour: near-black base, single blue accent family, warm accent reserved exclusively for engine-on lighting so engine state is legible at a glance. |
| NFR-VIS-7 | No lens flares, no chromatic aberration on UI, no animated scanline overlays across the full screen.                                                |

---

## 13. Failure Handling & Privacy

| ID       | Requirement                                                                                                                                              |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-ERR-1 | Camera unavailable / denied / in use by another app → distinct, specific message per case.                                                               |
| FR-ERR-2 | Tracking model load failure → environment stays rendered and interactive; tracking reports `UNAVAILABLE`.                                                |
| FR-ERR-3 | Vehicle model missing or invalid → explicit HUD state naming the problem. The app does not crash and does not silently show an empty garage.             |
| FR-ERR-4 | WebGL context loss is handled and recovered.                                                                                                             |
| FR-ERR-5 | No analytics, no telemetry, no third-party network calls at runtime.                                                                                     |
| FR-ERR-6 | Webcam frames are processed in-page and never written to storage, canvas exports, or the network. The privacy claim in FR-BOOT-2 must be literally true. |

---

## 14. Open Decisions Requiring Your Approval

These are deliberately unresolved. Each is flagged now so it is decided before the milestone that
depends on it, rather than assumed.

| ID   | Decision                                                                                                                                                                                                                                                             | Needed by   | My recommendation                                                                                                                                                                                                                                              |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OD-1 | No vehicle GLTF is available. Options: (a) you supply a licensed Agera model, (b) a clearly-marked, config-gated development proxy built from primitives exists purely to exercise the pipeline, (c) the pipeline is built and left untestable until a model exists. | Milestone 8 | **(a)** if you can supply one; otherwise **(b)** — gated behind an explicit dev flag, never a production path. It is a test fixture, not a placeholder shipped as content. Your standing rule is no placeholders without your say-so, so this needs your call. |
| OD-2 | The `hand_landmarker.task` model file must be vendored locally to satisfy FR-ERR-5 (no runtime CDN calls). It adds several MB to the repository.                                                                                                                     | Milestone 6 | Vendor it. A runtime CDN dependency contradicts the no-network requirement and breaks offline use.                                                                                                                                                             |
| OD-3 | Whether `C:\Scripts\hologarage` is the intended project location, and whether `C:\Scripts\Koeniggsegg\` is your intended model drop folder.                                                                                                                          | Milestone 4 | Proceed as assumed unless you say otherwise.                                                                                                                                                                                                                   |

---

## 15. Risks

| ID  | Risk                                                           | Impact | Mitigation                                                                                      |
| --- | -------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------- |
| R-1 | Gesture false positives make the app feel possessed.           | Severe | FR-REC-1/4/6, hysteresis, cooldowns, and dedicated confusion-pair verification (FR-REC-9).      |
| R-2 | Post-processing stack blows the 16.6 ms budget.                | High   | Quality tiers (NFR-PRF-8), per-effect profiling gates at Milestone 15.                          |
| R-3 | Poor lighting or a low-quality webcam degrades tracking badly. | High   | Confidence surfaced to HUD, grace periods, One Euro smoothing, guidance copy on low confidence. |
| R-4 | Vehicle GLTF never materializes (OD-1).                        | High   | Contract-first loader (§9); nothing about the architecture depends on a specific model.         |
| R-5 | Hand-tracking latency makes interaction feel disconnected.     | Medium | 30 Hz inference decoupled from render, prediction/interpolation between inference frames.       |
| R-6 | Users cannot discover the gesture vocabulary.                  | Medium | Always-visible cheat sheet (FR-HUD-2), live gesture readout (FR-HUD-1).                         |
| R-7 | Arm fatigue during extended use.                               | Medium | FR-CTX-2 hold limits; selection persists so gestures can be brief (FR-SEL-6).                   |
| R-8 | MediaPipe WASM/model version drift breaks tracking.            | Medium | Pinned versions, vendored assets (OD-2).                                                        |

---

## 16. Definition of Done

The 1.0 release is complete when all of the following hold on the reference hardware:

1. Every `FR-*` requirement is implemented or explicitly waived in `KNOWN_LIMITATIONS.md`.
2. Sustained ≥ 58 FPS averaged over 60 s of active interaction at the `BALANCED` tier.
3. Every gesture in §7.3 fires reliably for a first-time user across ten consecutive attempts, with
   zero false positives on the FR-REC-9 confusion pairs.
4. No unhandled exception across a 10-minute continuous session.
5. Strict TypeScript compiles with zero errors; ESLint passes with zero warnings.
6. All ten documents listed in the project brief exist, are current, and are accurate.
7. No runtime network requests after initial load (verified in DevTools).
8. Nothing in the codebase is a placeholder that was not explicitly approved.

---

## 17. Glossary

| Term           | Meaning                                                                          |
| -------------- | -------------------------------------------------------------------------------- |
| Landmark       | One of 21 tracked points on a hand.                                              |
| World landmark | Landmark expressed in metres, origin at the hand's geometric centre.             |
| Palm span      | Distance from index MCP (5) to pinky MCP (17); the app's metric scale reference. |
| Palm frame     | Orthonormal basis derived from the palm, used to anchor the hologram.            |
| Edge-triggered | Fires once when a condition becomes true.                                        |
| Level-driven   | Acts continuously while a condition is true.                                     |
| Hysteresis     | Using a lower threshold to exit a state than to enter it, preventing flicker.    |
| Quality tier   | A named bundle of render settings traded against performance.                    |
| Confusion pair | Two gestures whose landmark configurations differ minimally.                     |

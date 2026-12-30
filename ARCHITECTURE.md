# HoloGarage — Architecture

| Field      | Value                               |
| ---------- | ----------------------------------- |
| Product    | HoloGarage                          |
| Document   | ARCHITECTURE.md (Milestone 2)       |
| Status     | Draft — awaiting approval           |
| Version    | 0.1.0                               |
| Date       | 2026-07-29                          |
| Depends on | `PROJECT_SPEC.md` v0.1.0 (approved) |

> **Read with [§19, Milestone 15](#milestone-15).** The structure below is the one in the code; the garage
> environment it describes is not, and a few details changed on contact with real browsers and hands.

`PROJECT_SPEC.md` defines **what** HoloGarage does. This document defines **how** it is built: module
boundaries, ownership, data flow, and the reasoning behind each structural decision.

Significant decisions are recorded as **ADR-n** blocks stating why the decision exists, what else was
considered, what it costs, and why it wins. Requirement IDs (`FR-*`, `NFR-*`) refer to the spec.
§18 traces every spec requirement group to its owning module.

---

## 1. Architectural Thesis

Three forces shape this system. Everything below is downstream of them.

**1. Two clocks.** Hand inference runs at ~30 Hz; rendering runs at 60 Hz (FR-TRK-2, NFR-PRF-1).
Every consumer of hand data therefore sees _stale_ data on roughly half of all frames. Naively
consuming the latest sample produces visible 30 Hz stepping — precisely the "jitter and snapping"
the spec forbids. The clock mismatch must be resolved explicitly and in one place, not ad hoc at
each consumer.

**2. Two programming models.** React is declarative and re-renders to express change. Three.js is
imperative and mutates in place. Hand position changes 60 times a second; routing that through
React's render cycle would cost far more than the entire 16.6 ms budget (NFR-PRF-2/3). But scene
_composition_ — which objects exist, whether the vehicle is mounted, what the HUD shows — genuinely
benefits from React's declarative model.

**3. Precision-favouring input.** Gestures are noisy, probabilistic, and occasionally wrong
(FR-REC-1). Signal conditioning cannot be scattered across consumers or the tuning problem becomes
intractable.

### 1.1 The organizing principle: hot path / cold path

Every piece of runtime data in HoloGarage is classified as **hot** or **cold**, and the
classification determines how it is stored, transported, and consumed.

|                           | Hot path                                                                                                  | Cold path                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Nature**                | Continuous, numeric, per-frame                                                                            | Discrete, semantic, event-driven                                                                 |
| **Examples**              | Landmark positions, palm frame, pinch strength, door angle in radians, wheel angular velocity, frame time | Tracking status, which door is `open`, engine on/off, selected part ID, quality tier, fault list |
| **Rate**                  | 30–60 Hz                                                                                                  | ≤ 10 Hz, usually far less                                                                        |
| **Stored in**             | Pre-allocated mutable structs owned by their system                                                       | Zustand store                                                                                    |
| **Read by**               | Frame orchestrator and systems, synchronously                                                             | React components, reactively                                                                     |
| **Triggers React render** | **Never**                                                                                                 | Yes                                                                                              |
| **Allocation**            | Zero per frame (NFR-PRF-2)                                                                                | Unconstrained; happens rarely                                                                    |

This single rule resolves force #2 and is the reason the state design in §5 looks the way it does.
It is the most important convention in the codebase.

### 1.2 The seam that keeps subsystems independent

Gesture recognition must not know that doors exist. The vehicle must not know that MediaPipe exists.
Between them sits an **intent layer**: a small, explicit vocabulary of commands
(`SET_DOOR_TARGET`, `START_ENGINE`, `GRAB_UPDATE`…) produced by resolving _gesture + selection +
vehicle state_ together.

This is what makes FR-GST-15 (pinch is modal) and FR-GST-14 (add a gesture by writing one recognizer
plus one registry entry) achievable rather than aspirational. The pinch recognizer reports "thumb
and index are 0.31 apart, strength 0.82". The intent resolver — which _does_ know a wheel is
selected — turns that into `SPIN_WHEEL`. Neither layer grows when the other does.

---

## 2. System Overview

### 2.1 Component diagram

```mermaid
flowchart TB
    subgraph WORKER["Worker thread"]
        VS[Video frame source]
        HL[HandLandmarker<br/>MediaPipe Tasks Vision]
        OEF[One Euro filter<br/>per landmark]
        VS --> HL --> OEF
    end

    subgraph PERCEPTION["perception/ — main thread"]
        CAM[CameraService<br/>getUserMedia, lifecycle]
        SRC[HandTrackingSource<br/>interface]
        SB[SampleBuffer<br/>previous + current]
        PF[PalmFrameBuilder<br/>metric frame, §6 spec]
        SRC --> SB --> PF
    end

    subgraph GESTURES["gestures/"]
        REG[GestureRegistry]
        REC[Recognizers<br/>pure functions]
        EVAL[GestureEvaluator<br/>hysteresis, hold, cooldown, arbitration]
        REG --> REC --> EVAL
    end

    subgraph INTENT["intent/"]
        IR[IntentResolver]
        IQ[IntentQueue<br/>pooled, per-frame]
        IR --> IQ
    end

    subgraph SYSTEMS["systems/"]
        SEL[SelectionSystem<br/>raycast, hover, select]
        SPAWN[SpawnSystem]
        DOOR[DoorController]
        WHEEL[WheelController]
        ENGINE[EngineController]
        MANIP[ManipulationSystem<br/>grab, rotate]
        QUAL[QualityController]
        AUD[AudioEngine]
    end

    subgraph SCENE["scene/ — React Three Fiber"]
        ORCH[FrameOrchestrator<br/>single useFrame]
        RIG[VehicleRig]
        ENV[Environment, floor, fog, particles]
        FX[EffectComposer]
    end

    subgraph STATE["state/ — Zustand"]
        STORE[(Cold state slices)]
    end

    UI[ui/ — DOM HUD overlay]

    CAM -.transferred ReadableStream of VideoFrame.-> WORKER
    CAM --> SRC
    WORKER -.transferred ArrayBuffer.-> SRC
    PF ==>|HandFrame, hot| EVAL
    PF ==>|HandFrame, hot| SEL
    EVAL ==>|GestureState, hot| IR
    EVAL -->|GestureEvent, cold| STORE
    SEL -->|selection changed| STORE
    IQ ==> SPAWN & DOOR & WHEEL & ENGINE & MANIP
    SPAWN & DOOR & WHEEL & ENGINE & MANIP ==>|mutate| RIG
    ORCH -.drives in fixed order.-> PF & EVAL & IR & SEL & SPAWN & DOOR & WHEEL & ENGINE & MANIP & QUAL
    ORCH -->|telemetry @ 10 Hz| STORE
    STORE --> UI
    STORE --> SCENE
    RIG --> FX
    ENV --> FX
    ENGINE --> AUD
    SPAWN --> AUD
```

Heavy arrows (`==>`) are hot-path data; thin arrows are cold-path. Note that no heavy arrow ever
touches the store or the UI.

### 2.2 Subsystem responsibilities

| Subsystem     | Owns                                                                                                                 | Explicitly does _not_ own                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `perception/` | Webcam lifecycle, worker lifecycle, landmark filtering, temporal reconstruction, palm frame derivation, metric scale | Any notion of gesture, vehicle, or scene                     |
| `gestures/`   | Recognizer implementations, confidence scoring, temporal stability, arbitration                                      | What a gesture _means_; anything about the vehicle           |
| `intent/`     | Translating gesture + context into commands                                                                          | How commands are executed                                    |
| `systems/`    | Executing intents by mutating the scene; continuous simulation (door angles, wheel inertia, engine intensity)        | Producing React elements; knowing how gestures were detected |
| `models/`     | GLTF loading, part discovery, contract validation, rig construction                                                  | Animating anything                                           |
| `animations/` | Motion primitives (springs, damping), the spawn timeline, mixer wrapper                                              | Deciding _when_ to animate                                   |
| `scene/`      | Scene graph composition, the single frame loop, cameras, lighting, post-processing                                   | Business logic of any kind                                   |
| `state/`      | Cold, semantic state and its transitions                                                                             | Any per-frame numeric value                                  |
| `ui/`         | DOM overlay, HUD, diagnostics panels                                                                                 | Reading hot data directly                                    |
| `config/`     | Every tunable constant                                                                                               | Logic                                                        |

### 2.3 End-to-end data flow

```mermaid
sequenceDiagram
    autonumber
    participant W as Worker
    participant P as perception
    participant O as FrameOrchestrator
    participant G as gestures
    participant I as intent
    participant S as systems
    participant R as VehicleRig
    participant Z as store

    W-->>P: sample (21×3 landmarks + world landmarks + handedness) @30 Hz
    P->>P: push into SampleBuffer (previous ← current)
    loop every rendered frame @60 Hz
        O->>P: reconstruct(now) → HandFrame (interpolated palm frame)
        O->>G: evaluate(HandFrame) → GestureState
        G-->>Z: GestureEvent on edge only
        O->>S: SelectionSystem.update(HandFrame) → hover/select
        S-->>Z: selection changed (cold)
        O->>I: resolve(GestureState, selection, vehicleState) → IntentQueue
        O->>S: drain queue, fixed system order
        S->>R: mutate Object3D transforms / uniforms
        O->>Z: telemetry flush (throttled to 10 Hz)
    end
```

The critical property: steps 3–9 execute in a fixed, explicit order every frame with **zero
allocations**, and only steps 5, 7 and 10 ever touch the store.

---

## 3. Folder Structure

```
src/
├── assets/          Bundled static files (audio, icons, optional HDRI)
├── components/      Domain-agnostic presentational React primitives
├── config/          All tunable constants — the only place magic numbers live
├── gestures/        Recognizers, registry, evaluator
├── hooks/           React ↔ store ↔ systems bridges
├── intent/          Intent types + resolver          ← added, see ADR-1
├── models/          Vehicle loading, part discovery, rig, contract validation
├── perception/      Camera, tracking source, worker, filtering, palm frame  ← added, ADR-1
├── scene/           R3F scene graph, frame orchestrator, environment, effects
├── state/           Zustand store and slices
├── systems/         Runtime controllers that mutate the scene
├── types/           Shared type declarations
├── ui/              HUD and overlay React components
├── utils/           Pure helpers: math, filters, pooling, disposal
└── animations/      Motion primitives, spawn timeline, mixer wrapper
```

### 3.1 Why each folder exists

| Folder        | Reason for existing                                                                                                                                      | Boundary rule                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `assets/`     | Vite-processed static imports, hashed and cache-busted                                                                                                   | No code                                             |
| `components/` | Reusable presentational primitives (`Panel`, `Readout`, `StatusDot`) shared by HUD and diagnostics. Keeps `ui/` about _composition_, not markup minutiae | No store access, no domain knowledge — props only   |
| `config/`     | Spec §10.2 and §8 require every threshold to be configuration rather than a literal. One location makes tuning a data exercise, not a code hunt          | Imports nothing but `types/`                        |
| `gestures/`   | FR-REC-3 requires recognizers be pure functions. Isolating them makes that enforceable and unit-testable without a camera                                | May import `types`, `config`, `utils` only          |
| `hooks/`      | The only sanctioned place where React subscribes to the store or reaches a system                                                                        | May import anything except `scene/`                 |
| `intent/`     | The seam of §1.2                                                                                                                                         | Imports `types`, `config`. Never imports `systems/` |
| `models/`     | Vehicle asset concerns are large and change independently of interaction logic (G-4)                                                                     | Produces a `VehicleRig`; never animates it          |
| `perception/` | Camera, WASM, worker and filtering are I/O-heavy and impure — the opposite of `gestures/`                                                                | Emits `HandFrame`; knows nothing downstream         |
| `scene/`      | R3F components and the frame loop                                                                                                                        | May import everything; **nothing imports it**       |
| `state/`      | Cold state, isolated so any module can read it without cycles                                                                                            | Imports `types` only                                |
| `systems/`    | Per-frame controllers with lifetimes independent of React mounting                                                                                       | May import `models`, `animations`, `state`, `utils` |
| `types/`      | Shared contracts                                                                                                                                         | Imports nothing                                     |
| `ui/`         | DOM overlay (FR-HUD-3)                                                                                                                                   | Store + `components/` only; never touches Three.js  |
| `utils/`      | Pure, dependency-free helpers                                                                                                                            | Imports `types` only                                |
| `animations/` | Motion vocabulary shared by every controller so "premium motion" is one implementation, not seven                                                        | Imports `utils`, `config`                           |

> **ADR-1 — Adding `perception/` and `intent/` to the approved folder list**
> **Why:** The approved structure has no home for webcam/WASM/worker code or for gesture→action
> mapping. The only candidate was `gestures/`.
> **Alternatives:** (a) Put tracking inside `gestures/`. (b) Put tracking in `systems/` and mapping
> inside recognizers. (c) Add the two folders.
> **Trade-offs:** (a) makes `gestures/` impure and untestable without a camera, violating FR-REC-3,
> and forces every recognizer test to mock MediaPipe. (b) forces recognizers to know about doors and
> wheels, directly contradicting FR-GST-14/15 — adding a gesture would then mean editing vehicle
> code. (c) costs two extra top-level folders.
> **Decision:** (c). Two folders is a small price for keeping the recognizer layer pure and the
> gesture vocabulary independently extensible, both of which are explicit spec requirements.

### 3.2 Dependency direction and cycle prevention

Modules form a strict layered DAG. Imports may only point **downward**.

```mermaid
flowchart TD
    UI[ui] --> HOOKS[hooks]
    SCENE[scene] --> HOOKS
    SCENE --> SYSTEMS[systems]
    HOOKS --> SYSTEMS
    HOOKS --> STATE[state]
    SYSTEMS --> INTENT[intent]
    SYSTEMS --> MODELS[models]
    SYSTEMS --> ANIM[animations]
    SYSTEMS --> STATE
    INTENT --> GESTURES[gestures]
    GESTURES --> PERCEPTION[perception]
    PERCEPTION --> UTILS[utils]
    MODELS --> UTILS
    ANIM --> UTILS
    UTILS --> TYPES[types]
    CONFIG[config] --> TYPES
    STATE --> TYPES
    UI --> COMPONENTS[components]
```

Three rules make cycles structurally impossible rather than merely discouraged:

1. **`state/` is a sink.** It imports only `types/`. Any module may read it; it may call nothing.
   This is why systems can consult state without a cycle.
2. **`scene/` is a source.** Nothing imports `scene/`. All React-specific composition terminates
   there.
3. **Communication upward is by data, never by import.** A system never imports a scene component to
   notify it; it writes to state or mutates a rig object the scene already holds.

**Enforcement:** ESLint `import/no-cycle` plus `import/no-restricted-paths` zone rules encoding the
graph above, configured in Milestone 4. A violation is a build failure, not a review comment.

---

## 4. Runtime Lifecycle

### 4.1 Startup

Startup is staged so the environment renders before anything can fail (FR-BOOT-1). Nothing in
stages 2–4 can white-screen the app.

```mermaid
flowchart TD
    A[main.tsx mounts App] --> B[Capability probe:<br/>WebGL2, WASM, getUserMedia, Web Audio]
    B -->|missing| B1[Render CapabilityGate<br/>naming the exact missing feature — NFR-PLT-4]
    B -->|ok| C[Mount Canvas: environment, floor,<br/>fog, particles, camera drift, composer]
    C --> D[Environment is live and drifting<br/>— user never sees a blank screen]
    D --> E{Parallel initialization}
    E --> F[CameraService.start<br/>getUserMedia]
    E --> G[TrackingSource.init<br/>WASM + hand_landmarker.task]
    E --> H[VehicleLoader.load<br/>GLTF + Draco/Meshopt]
    F -->|denied / in-use / absent| F1[Fault CAMERA_*<br/>retry affordance — FR-BOOT-3]
    G -->|failed| G1[Fault TRACKING_UNAVAILABLE<br/>scene stays interactive — FR-ERR-2]
    H -->|failed / absent| H1[Fault VEHICLE_*<br/>named HUD state — FR-ERR-3]
    F --> I[Bind stream to tracking source]
    G --> I
    I --> J[status READY — FR-BOOT-4]
    H --> K[Part discovery + contract validation]
    K --> L[Rig built, materials patched,<br/>surface sampled for spawn particles]
    J --> M[AwaitingHand]
    L --> M
    M --> N[Open palm → Spawning → Active]
```

Stage ordering rationale:

- The **capability probe runs first** because every later stage assumes its results, and a clear
  "your browser lacks WebGL2" beats a cascade of downstream errors.
- The **scene mounts before permission is requested** (FR-BOOT-1/2). This also means a permission
  denial leaves a working, attractive app rather than an error page.
- **Camera, tracking model and vehicle load in parallel** (NFR-PRF-6). They are independent; serial
  loading would roughly triple time-to-ready against the 4 s budget (FR-BOOT-5).
- **Vehicle load does not gate `READY`.** Tracking readiness and vehicle readiness are separate
  states because either can succeed without the other, and conflating them would make a missing
  model look like a tracking failure.

### 4.2 Asset initialization

| Asset                                   | Loader                                                 | Timing                                   | Failure mode                          |
| --------------------------------------- | ------------------------------------------------------ | ---------------------------------------- | ------------------------------------- |
| `hand_landmarker.task` + MediaPipe WASM | `FilesetResolver` from vendored local path (spec OD-2) | Parallel, on boot                        | `TRACKING_UNAVAILABLE`                |
| Vehicle GLTF                            | `GLTFLoader` + `DRACOLoader` + `MeshoptDecoder`        | Parallel, on boot                        | `VEHICLE_MISSING` / `VEHICLE_INVALID` |
| KTX2 textures (if present)              | `KTX2Loader`, transcoder detected per-device           | With GLTF                                | Falls back to uncompressed            |
| Audio                                   | Web Audio; procedural synthesis graph (FR-AUD-3)       | Lazily, on first user gesture (FR-AUD-1) | Silent, non-fatal                     |
| Environment                             | Lightformer rig → cubemap render target (FR-AST-8)     | With scene mount                         | N/A — no external file                |

Decoder workers (Draco, Meshopt, KTX2) are created once, shared, and disposed at shutdown.

### 4.3 Webcam initialization

`CameraService` requests a 1280×720 @ 30 fps stream with `facingMode: 'user'`, degrading to 640×480
if unavailable. It owns the `MediaStream` exclusively — nothing else may call `getUserMedia`.

The video element is `muted`, `playsInline`, off-DOM, and **never rendered full-screen** (FR-TRK-6).
It exists solely as a frame source. The optional diagnostic inset draws a downscaled copy.

Error mapping is explicit, satisfying FR-ERR-1:

| DOMException           | Fault code           | User-facing meaning                             |
| ---------------------- | -------------------- | ----------------------------------------------- |
| `NotAllowedError`      | `CAMERA_DENIED`      | Permission refused — retry available            |
| `NotFoundError`        | `CAMERA_ABSENT`      | No camera on this device                        |
| `NotReadableError`     | `CAMERA_BUSY`        | Another application is using the camera         |
| `OverconstrainedError` | `CAMERA_CONSTRAINTS` | Falls back to relaxed constraints automatically |

### 4.4 MediaPipe initialization

> **ADR-2 — Hand inference runs in a Web Worker, behind a swappable interface**
> **Why:** NFR-PRF-1 forbids inference stalling the render loop. `detectForVideo` on the main thread
> injects a multi-millisecond spike into the same thread that must finish a frame in 16.6 ms.
> **Alternatives:** (a) Main thread, throttled to every other frame. (b) Worker +
> `createImageBitmap` copies from the main thread. (c) Worker + `MediaStreamTrackProcessor`, which
> delivers `VideoFrame`s directly inside the worker.
> **Trade-offs:** (a) is simplest and always works, but the spike lands on the critical path and
> shows up as periodic frame drops — exactly the stutter the spec forbids. (b) still performs a
> per-frame copy on the main thread. (c) removes the main thread from the loop entirely, but
> `MediaStreamTrackProcessor` is Chromium-only and MediaPipe's GPU delegate in a worker requires
> `OffscreenCanvas`, which is a less-travelled path with real fragility risk (spec R-8).
> **Decision:** (c) primary, (a) fallback, both implementing a single `HandTrackingSource` interface
> selected by capability probe. Chromium-only is already the supported target (NFR-PLT-1), so (c)
> costs nothing in reach. The interface means the fallback is a runtime branch, not an architectural
> one — and it is the same seam AR/WebXR hand input would later plug into (§17).

The worker sends back, per sample, a single pre-allocated `Float32Array` (2 hands × 21 landmarks ×
3 components, plus world landmarks, handedness and confidence in a header). Buffers are transferred
and **returned to the worker for reuse**, so steady-state sampling allocates nothing (NFR-PRF-2).

The One Euro filter (FR-REC-8) runs **inside the worker**, at sample rate. Filtering belongs at the
sample clock, not the render clock: running it at 60 Hz over 30 Hz data would filter duplicate
samples and distort its velocity estimate.

### 4.5 Scene initialization

The R3F `<Canvas>` is configured once with ACES Filmic tone mapping (NFR-VIS-5), a device pixel
ratio clamped by quality tier, and `frameloop="always"`. Scene contents mount in dependency order:
camera rig and lighting first (unconditional), then environment and floor, then the vehicle —
which mounts only once the rig exists, via a conditional render driven by cold state.

### 4.6 Shutdown

A `DisposalRegistry` tracks every disposable resource at creation time. Shutdown — on unmount or
`beforeunload` — runs teardown in reverse dependency order:

```mermaid
flowchart LR
    A[Stop frame orchestrator] --> B[Kill GSAP timelines]
    B --> C[Stop AnimationMixer,<br/>uncache root]
    C --> D[Terminate worker,<br/>free WASM]
    D --> E[Stop MediaStream tracks,<br/>release camera LED]
    E --> F[Close AudioContext]
    F --> G[Dispose geometries, materials,<br/>textures, render targets]
    G --> H[Dispose composer + renderer,<br/>lose context explicitly]
```

Two lifecycle details that are easy to get wrong and are therefore specified here:

- **`visibilitychange`** suspends inference and pauses the audio graph when the tab is hidden. The
  render loop is already throttled by the browser; inference is not, and would otherwise keep the
  GPU and camera busy in a background tab.
- **WebGL context loss** (FR-ERR-4) is handled, not merely logged. Three.js re-uploads geometries and
  textures automatically on restore because it retains the CPU-side data; what does _not_ survive is
  the composer's render targets. `onContextRestored` therefore rebuilds the effect chain and forces
  a material recompile, then resumes the orchestrator.

---

## 5. State Management

### 5.1 The classification rule

From §1.1: **the store holds discrete, semantic state; continuous numeric state lives in
system-owned mutable records.** Applied concretely:

| Concept   | Cold (store)                                                           | Hot (system-owned)                           |
| --------- | ---------------------------------------------------------------------- | -------------------------------------------- |
| Doors     | `'closed' \| 'opening' \| 'open' \| 'closing' \| 'grabbed'`            | `angleRad`, `targetRad`, `velocity`          |
| Wheels    | `spinning: boolean`                                                    | `angularVelocity`, `angleRad` per wheel      |
| Engine    | `running: boolean`                                                     | `intensity` (0→1 ramp driving all emissives) |
| Tracking  | `'initializing' \| 'ready' \| 'tracking' \| 'lost' \| 'unavailable'`   | Landmark arrays, palm frame                  |
| Gesture   | Last fired discrete gesture + timestamp                                | Per-gesture confidence, pinch strength       |
| Selection | `selectedPartId`, `hoveredPartId`                                      | Ray origin/direction, hit distance           |
| Vehicle   | `'idle' \| 'loading' \| 'ready' \| 'spawning' \| 'active' \| 'failed'` | Rig transforms, materialization progress     |
| Quality   | Current tier                                                           | Rolling frame-time samples                   |

A door's _state_ changes a handful of times per session and drives HUD text — cold. A door's _angle_
changes 60 times a second and drives a quaternion — hot. Both exist; they are simply stored where
their access pattern belongs.

> **ADR-3 — Zustand holds only cold state; hot state never enters it**
> **Why:** Continuous values in a reactive store cause 60 Hz re-renders, blowing NFR-PRF-2/3 and
> making React the bottleneck in a graphics application.
> **Alternatives:** (a) Everything in Zustand, components use narrow selectors. (b) Everything in
> Zustand, all reads transient via `subscribe`. (c) Split by access pattern (chosen).
> **Trade-offs:** (a) still runs selector comparisons for every subscriber at 60 Hz and produces
> garbage on every `setState`. (b) works mechanically but makes the store's contents a lie — nothing
> in it is actually reactive, and newcomers will wire a component to it and destroy performance. (c)
> requires developers to learn one rule.
> **Decision:** (c). The rule is teachable in one sentence, and it makes the wrong thing hard to do
> instead of merely discouraged: hot values are not reachable from a React component at all.

### 5.2 Slices

The store is composed from independent slice creators, each owning one concern:

| Slice              | Contents                                                                  |
| ------------------ | ------------------------------------------------------------------------- |
| `sessionSlice`     | Boot phase, capability probe results, secure-context status               |
| `trackingSlice`    | Tracking status, hand count, handedness, confidence band, camera fault    |
| `gestureSlice`     | Last discrete gesture per hand, fire timestamp, active continuous gesture |
| `selectionSlice`   | Hovered part, selected part, selection source                             |
| `vehicleSlice`     | Load status, contract validation summary, part availability flags         |
| `interactionSlice` | Door states, engine running, wheel spinning flags                         |
| `qualitySlice`     | Active tier, auto-demotion history, user override                         |
| `audioSlice`       | Muted, unlocked, master volume                                            |
| `diagnosticsSlice` | FPS, frame time, inference rate, fault list                               |

Slices never import one another. Cross-slice reactions (for example, engine-off must stop wheel
spin) live in **explicit subscriptions registered at startup**, not in slice internals. A slice that
reaches into another slice's state is the first step toward an unmaintainable store.

### 5.3 Reactive vs non-reactive access

Three sanctioned access patterns, and nothing else:

| Pattern       | Used by                                                   | Mechanism                                                                          |
| ------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Reactive**  | React components                                          | `useStore(selector)` via a hook in `hooks/`; re-renders on change                  |
| **Transient** | Systems needing to react to a cold change without polling | `useStore.subscribe(selector, cb)` (`subscribeWithSelector` middleware); no render |
| **Snapshot**  | Systems inside the frame loop                             | `useStore.getState()`; a plain object read, no subscription, no allocation         |

Systems inside `useFrame` always use **snapshot**. Subscribing per frame would be both pointless and
expensive.

### 5.4 What lives in React and what does not

| Inside React                            | Outside React                          |
| --------------------------------------- | -------------------------------------- |
| Scene composition (which nodes exist)   | Every per-frame transform              |
| Conditional mounting (vehicle present?) | Gesture evaluation                     |
| HUD and all DOM                         | Intent resolution                      |
| Fault and diagnostic panels             | Controllers and their simulation state |
| Quality tier → renderer settings        | Raycasting                             |
| Lifecycle wiring via effects            | Audio graph                            |

Systems are **plain classes with explicit `init` / `update(dt)` / `dispose` methods**, instantiated
once and held in a context. They are not hooks and not components, so their lifetime is independent
of React reconciliation — which matters because a controller mid-animation must not be destroyed and
recreated because a parent re-rendered.

---

## 6. Rendering Architecture

### 6.1 Division of responsibility

| React Three Fiber                    | Raw Three.js                          |
| ------------------------------------ | ------------------------------------- |
| Declares the scene graph             | Everything inside the frame           |
| Manages object lifetime and disposal | Matrix math, quaternions, raycasting  |
| Provides the RAF loop and `useFrame` | Material patching and custom uniforms |
| Wires renderer configuration         | Instanced buffers, render targets     |

The dividing line: **R3F decides what exists; Three.js decides what it looks like this frame.**
No `useState` ever holds a transform.

### 6.2 Render loop ownership

> **ADR-4 — A single `FrameOrchestrator` owns the frame; systems do not call `useFrame`**
> **Why:** Systems have real ordering dependencies. Selection must run after the palm frame is
> reconstructed but before intents resolve; door angles must update before the mixer writes; audio
> must read vehicle position after it moves. R3F executes same-priority `useFrame` callbacks in
> _subscription order_, which is component mount order — an implicit dependency on the React tree
> that breaks silently when a component is moved.
> **Alternatives:** (a) One `useFrame` per system, ordering by priority numbers. (b)
> `frameloop="never"` with a hand-rolled RAF calling `advance()`. (c) One orchestrator invoking
> systems from an explicit ordered array.
> **Trade-offs:** (a) is idiomatic but scatters the ordering contract across a dozen files as bare
> integers, and R3F disables automatic rendering as soon as any priority exceeds 0 — which
> `EffectComposer` already does — making the interaction subtle. (b) gives total control at the cost
> of reimplementing R3F's loop and losing its invalidation handling. (c) is marginally less idiomatic
> but puts the entire per-frame contract in one readable list.
> **Decision:** (c). The orchestrator registers `useFrame(update, 0)`; `EffectComposer` renders at
> priority 1. Ordering lives in one array, profiling has one instrumentation point, and adding a
> system means adding one line in a place where its ordering is visible next to its peers.

Fixed execution order per frame:

```
1  perception.reconstruct(now)      → HandFrame for this render time
2  gestures.evaluate(handFrame)     → GestureState, edge events
3  selection.update(handFrame)      → hover/select via raycast
4  intent.resolve(...)              → IntentQueue
5  systems.drain(queue)             → apply commands
6  spawn.update(dt)                 → materialization progress
7  doors.update(dt)                 → angle springs
8  wheels.update(dt)                → inertia integration
9  engine.update(dt)                → emissive intensity, vibration
10 manipulation.update(dt)          → grab/rotate damping
11 mixer.update(dt)                 → clip-driven channels (last writer)
12 audio.sync()                     → listener + engine source position
13 quality.sample(frameTime)        → tier hysteresis
14 telemetry.flush()                → throttled to 10 Hz
    → EffectComposer renders (priority 1)
```

The mixer runs at step 11 deliberately: where a clip exists it is authoritative (FR-AST-6), so it
writes last and wins over any procedural value for the same channel.

### 6.3 Scene graph design

```mermaid
flowchart TD
    ROOT[Scene] --> CAMRIG[CameraRig<br/>drift applied to parent, not camera]
    CAMRIG --> CAM[PerspectiveCamera]
    ROOT --> ENVGRP[EnvironmentGroup]
    ENVGRP --> LF[Lightformer rig → cubemap]
    ENVGRP --> FLOOR[Reflective floor + grid]
    ENVGRP --> FOG[Volumetric fog]
    ENVGRP --> AMB[Ambient particle field — 1 draw call]
    ROOT --> HOLO[HologramAnchor<br/>position driven by palm frame]
    HOLO --> FLOAT[FloatOffset<br/>idle bob, FR-SPN-5]
    FLOAT --> ORIENT[VehicleOrientation<br/>user rotation, FR-GST-4/12]
    ORIENT --> NORM[NormalizationNode<br/>uniform scale to 0.35 m, FR-SPC-6]
    NORM --> GLTF[Loaded GLTF root]
    GLTF --> BODY[Body]
    GLTF --> DOORS[Door pivots ×2]
    GLTF --> WHEELS[Wheel pivots ×4]
    GLTF --> LIGHTS[Emissive groups]
    HOLO --> SPAWNFX[Spawn particle system]
```

The nested transform chain exists so that **each system owns exactly one node** and never has to
compose its effect with another system's. Palm tracking writes `HologramAnchor`. Idle float writes
`FloatOffset`. User rotation writes `VehicleOrientation`. Scale normalization writes
`NormalizationNode` once at load. Composition is handled by the scene graph — which is what a scene
graph is for — instead of by systems multiplying matrices and fighting each other.

This directly serves the "one owner per channel" rule (§10.1) and is what makes it enforceable.

---

## 7. Hand-Tracking Pipeline

```mermaid
flowchart LR
    A[MediaStream<br/>720p @30fps] --> B[VideoFrame<br/>in worker]
    B --> C[HandLandmarker<br/>detectForVideo]
    C --> D[landmarks<br/>normalized image space]
    C --> E[worldLandmarks<br/>metres]
    C --> F[handedness + score]
    D --> G[One Euro filter<br/>per component, @30 Hz]
    E --> G
    G --> H[Transfer to main thread]
    H --> I[SampleBuffer<br/>previous + current + timestamps]
    I --> J[TemporalReconstructor<br/>@60 Hz]
    J --> K[PalmFrameBuilder<br/>origin, basis, palm span]
    K --> L[HandFrame — hot, pre-allocated]
    L --> M[Gesture evaluation]
    L --> N[Selection raycast]
    L --> O[Hologram anchor]
```

### 7.1 Stage responsibilities

| Stage                   | Responsibility                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| `CameraService`         | Stream acquisition, constraint negotiation, fault mapping, teardown                                      |
| `HandTrackingSource`    | Interface: `init`, `bind(stream)`, `onSample`, `dispose`. Two implementations (ADR-2)                    |
| One Euro filter         | Adaptive smoothing at sample rate (FR-REC-8)                                                             |
| `SampleBuffer`          | Retains the two most recent samples with timestamps; the entire basis for clock reconciliation           |
| `TemporalReconstructor` | Produces a `HandFrame` for an arbitrary render timestamp                                                 |
| `PalmFrameBuilder`      | Derives palm centroid, orthonormal basis, handedness-corrected normal, palm span (spec §6.3, FR-SPC-4/7) |

### 7.2 Reconciling 30 Hz data with 60 Hz rendering

> **ADR-5 — Interpolate between the last two samples by default; extrapolate only for the pointer**
> **Why:** Consuming the newest sample directly makes motion advance in 30 Hz steps, visible as
> stepping on a smoothly moving hand.
> **Alternatives:** (a) Use the latest sample as-is. (b) Interpolate between the last two samples,
> rendering ~one sample period in the past. (c) Extrapolate forward from sample velocity.
> **Trade-offs:** (a) is free but visibly steps. (b) is perfectly smooth and stable but adds ~33 ms
> of latency. (c) has no added latency but overshoots on direction changes and produces a
> rubber-banding artefact precisely when the hand does something interesting.
> **Decision:** (b) as the default, exposed as a per-consumer `TemporalPolicy`. The hologram anchor
> uses interpolation, because smoothness is the whole point and 33 ms on a floating object is
> imperceptible. The **pointer ray** uses light extrapolation, because pointing is a closed feedback
> loop where the user is actively correcting and latency is felt immediately. This is a genuine
> per-consumer trade-off, so the architecture exposes it as a choice rather than hard-coding one
> answer for everything.

Position is lerped; orientation is slerped on the palm frame quaternion, never on Euler angles.
`HandFrame` is a pre-allocated struct mutated in place — one instance per hand, for the process
lifetime.

### 7.3 Tracking loss

FR-TRK-4/FR-CTX-3 make loss a _pause_. On loss the reconstructor holds the last valid frame,
confidence decays to zero over the grace window, the hologram anchor eases toward a neutral hover
position, and no state is cleared. Re-acquisition blends the anchor back over ~300 ms rather than
snapping. Only after the grace window does cold state move to `lost`.

---

## 8. Gesture Architecture

### 8.1 Structure

```mermaid
flowchart TD
    HF[HandFrame] --> R1[openPalm]
    HF --> R2[pinch]
    HF --> R3[fist]
    HF --> R4[peace]
    HF --> R5[threeFingers]
    HF --> R6[thumbsUp]
    HF --> R7[point]
    HF --> R8[wristRoll]
    R1 & R2 & R3 & R4 & R5 & R6 & R7 & R8 --> SC[Confidence scores 0..1]
    SC --> ARB[Arbitration<br/>single winner, FR-REC-6]
    ARB --> TEMP[Temporal gate<br/>hold window + hysteresis + cooldown]
    TEMP --> GS[GestureState<br/>hot: continuous values]
    TEMP --> GE[GestureEvent<br/>cold: edge-triggered]
```

### 8.2 The registry

```ts
interface GestureRecognizer {
  readonly id: GestureId;
  readonly kind: 'discrete' | 'continuous';
  readonly params: GestureParams; // from config/, never literals
  evaluate(hand: HandFrame, out: GestureScore): void; // pure, no allocation
}
```

Recognizers are pure functions of a `HandFrame`, writing into a caller-supplied output struct
(FR-REC-3, NFR-PRF-2). They hold no state, know nothing of time, and know nothing of the vehicle —
which is exactly what makes them unit-testable against recorded landmark fixtures with no camera,
no GPU, and no scene.

Registration is a single array entry. Per FR-GST-14, adding a gesture is: write one recognizer file,
add one registry line, add one params block in `config/`. No other file changes.

> **ADR-6 — All temporal logic lives in the evaluator, never in recognizers**
> **Why:** Hold windows, hysteresis and cooldowns are the same problem for every gesture. Solving
> them per-recognizer means eight copies to tune and eight opportunities to get wrong.
> **Alternatives:** (a) Each recognizer manages its own history. (b) A shared temporal wrapper
> applied uniformly outside them.
> **Trade-offs:** (a) allows per-gesture tricks but makes recognizers stateful — which kills their
> testability and means the same bug must be fixed eight times. (b) means an unusual gesture needing
> bespoke timing must express it through parameters.
> **Decision:** (b). Uniform temporal behaviour is a feature, not a limitation: it is what makes the
> whole vocabulary feel consistent to a user. Per-gesture variation is expressed as parameters
> (`holdMs`, `releaseThreshold`, `cooldownMs`), which covers every case in the spec's §10.2.

### 8.3 Confidence, hysteresis, arbitration

Each recognizer emits a score in `[0,1]`. Per frame:

1. **Score** every registered recognizer against the current `HandFrame`.
2. **Arbitrate** — the highest score above `detectionThreshold` (0.70) wins; at most one discrete
   gesture is active per hand (FR-REC-6).
3. **Gate temporally** — the winner must hold for `holdMs` (200 ms) before firing.
4. **Apply hysteresis** — an active gesture persists until its score falls below
   `releaseThreshold` (0.55), not below the entry threshold. The gap is what stops flicker when a
   score hovers at the boundary.
5. **Enforce cooldown** — the same discrete gesture cannot re-fire within `cooldownMs` (600 ms).
6. **Emit** — discrete gestures fire once on the rising edge; continuous gestures publish a value
   every frame (FR-REC-7).

**Scale invariance** (FR-REC-5): every distance a recognizer computes is divided by palm span
(FR-SPC-4). A pinch is "thumb-to-index below 0.35 palm spans", never "below 40 pixels". This is what
keeps recognition stable as the user moves toward or away from the camera.

**Confusion pairs** (FR-REC-9): peace/three-fingers and fist/thumbs-up differ by one finger.
Rather than relying on arbitration alone, these recognizers are mutually exclusive _by
construction_ — each explicitly scores the discriminating finger's curl as a required term, so the
loser's score collapses rather than sitting just below the winner's. Milestone 7 verifies this
specifically.

### 8.4 Extensibility

Future gesture packs (§17) register additional recognizers into the same registry. Two-hand
gestures (FR-GST-13) are anticipated by giving the evaluator access to _both_ `HandFrame`s: a
two-hand recognizer is simply one whose `evaluate` reads both. No structural change is needed when
that milestone arrives — which is the test of whether this design actually satisfies FR-GST-14.

---

## 9. Interaction System

### 9.1 Selection pipeline

```mermaid
flowchart LR
    A[HandFrame — pointer policy] --> B{point gesture active?}
    B -->|no| C[Retain selection<br/>FR-SEL-6]
    B -->|yes| D[Ray: index tip origin,<br/>PIP→TIP direction]
    D --> E[Raycast, throttled to 30 Hz]
    E --> F{hit interactive part?}
    F -->|yes| G[hovered = partId<br/>emissive glow]
    F -->|no| H[hovered = null<br/>start clear timer]
    G --> I{dwell ≥ threshold?}
    I -->|yes| J[selected = partId<br/>outline + HUD label + tick]
    H --> K{empty ≥ clearMs?}
    K -->|yes| L[selected = null]
```

Design points:

- **The ray originates at the fingertip and points along the finger** (FR-SEL-1) — index PIP → TIP,
  not camera-through-screen. The user is pointing in the world, not at a cursor.
- **Raycasting is throttled to 30 Hz**, matching the input rate. Raycasting at 60 Hz against the
  same data twice is wasted work; hover feedback still lands well inside the 100 ms budget
  (FR-SEL-5).
- **The raycast set is explicit** (FR-SEL-2): the rig publishes an array of interactive meshes built
  once at load. Never `scene.children` — that would test fog volumes, floor and particles every ray.
- **Selection persists** when pointing stops (FR-SEL-6), which is what allows point-then-pinch as
  two sequential acts rather than one contorted simultaneous pose.

### 9.2 Interaction state machine

Extending the spec's §11 machine with the selection and manipulation sub-states:

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Hovering: ray hits part
    Hovering --> Idle: ray leaves
    Hovering --> Selected: dwell threshold
    Selected --> Selected: ray hits different part
    Selected --> Idle: empty dwell / fist
    Selected --> Grabbing: pinch begins
    Grabbing --> Manipulating: hand moves beyond deadzone
    Manipulating --> Grabbing: hand settles
    Grabbing --> Selected: pinch released
    Manipulating --> Settling: pinch released
    Settling --> Selected: motion resolved

    note right of Manipulating
        Behaviour depends on selected part:
        body → rotate vehicle
        door → drive door angle
        wheel → drive angular velocity
        Resolved by IntentResolver, not by
        the pinch recognizer (FR-GST-15)
    end note
```

`Settling` exists as a distinct state because release behaviour is part-specific and takes time:
wheels decelerate under inertia (FR-WHL-4), doors settle to the nearer limit (FR-DOR-4), the body
damps to rest. Modelling settling explicitly prevents the classic bug where a new grab begins while
the previous release is still animating.

### 9.3 Intent vocabulary

```ts
type Intent =
  | { type: 'SPAWN_VEHICLE' }
  | { type: 'SET_DOOR_TARGET'; door: DoorId; target: number } // normalized 0..1
  | { type: 'CLOSE_ALL_DOORS' }
  | { type: 'START_ENGINE' }
  | { type: 'SELECT_PART'; part: PartId | null }
  | { type: 'GRAB_BEGIN'; part: PartId }
  | { type: 'GRAB_UPDATE'; deltaWorld: Vector3; deltaRotation: Quaternion }
  | { type: 'GRAB_END' }
  | { type: 'ROTATE_VEHICLE'; deltaYaw: number; deltaPitch: number }
  | { type: 'SPIN_WHEEL'; wheel: WheelId; angularVelocity: number };
```

Intents are drawn from a pre-allocated pool and recycled each frame (NFR-PRF-2). The queue is
drained in the fixed system order of §6.2, so command effects are deterministic and reproducible —
which also makes the whole interaction layer replayable from a recorded intent log, a property that
will matter for testing in Milestone 7.

---

## 10. Vehicle System

### 10.1 Loading pipeline

```mermaid
flowchart TD
    A[VehicleLoader<br/>GLTF + Draco + Meshopt + KTX2] --> B[Raw GLTF scene]
    B --> C[PartResolver<br/>name patterns from config, FR-AST-5]
    C --> D[ContractValidator<br/>FR-AST-7]
    D --> E[ValidationReport<br/>found / matched / degraded]
    E --> F[Store: part availability flags — cold]
    D --> G[NormalizationPass<br/>measure bounds → uniform scale to 0.35 m<br/>orientation correction, FR-SPC-6, FR-AST-3/4]
    G --> H[PivotBuilder<br/>derive hinge + wheel axes from bounds]
    H --> I[MaterialPatcher<br/>hologram uniforms injected]
    I --> J[SurfaceSampler<br/>points for spawn particles]
    J --> K[VehicleRig — hot, plain data]
    K --> L[Controllers bind to rig]
```

`VehicleRig` is a plain structure of `Object3D` references, derived axes, material references and a
shared uniforms object. It is **not** React state and **not** in the store; the store holds only its
status and the validation summary (§5.1).

### 10.2 Part discovery

Resolution is by configurable case-insensitive name patterns, ordered most-specific first, applied
against a single traversal of the GLTF scene. Every mesh is matched at most once. The resulting
report drives graceful degradation: a missing steering wheel disables one flourish, a missing wheel
set disables FR-WHL-*, and each is _reported_, never thrown (FR-AST-7, FR-ERR-3).

**Pivot derivation** (FR-AST-5): a door's hinge is derived from its bounding box in vehicle-local
space — the vertical edge nearest the vehicle's forward extent on that side. Because derived pivots
are a heuristic and real vehicles vary (the Agera's dihedral synchro-helix doors are not a simple
hinge), the axis is always overridable per model in `config/`, and an authored animation clip
overrides it entirely (FR-AST-6). The heuristic is a sensible default, not a claim of correctness.

### 10.3 Controllers

| Controller           | Hot state                               | Behaviour                                                                                                                                       |
| -------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `DoorController`     | Per door: `angle`, `target`, `velocity` | Critically-damped spring toward target; clamps to `[0, 72°]`; on release settles to nearer limit (FR-DOR-1/2/4/5)                               |
| `WheelController`    | Per wheel: `angle`, `angularVelocity`   | Integrates velocity; applies friction on release until rest; rotation applied to wheel pivot only, so calipers stay fixed (FR-WHL-3/4/5/6)      |
| `EngineController`   | `intensity` 0→1, vibration phase        | Staged emissive ramp (headlights → brake lights → dash → exhaust), drives a single shared uniform so all emissives stay coherent (FR-ENG-2/4/6) |
| `ManipulationSystem` | Grab anchor, rotation velocity          | Applies grab deltas to `VehicleOrientation` with damping and inertia (FR-GST-3/4/12)                                                            |
| `SpawnSystem`        | Timeline progress                       | Advances the paused GSAP timeline, drives particle and materialization uniforms (FR-SPN-1)                                                      |

Controllers are constructed with a `VehicleRig` and disposed with it. They never query the GLTF by
name at runtime — all lookup happens once, at load.

> **ADR-7 — Emissive state is one shared uniform, not per-material state**
> **Why:** FR-ENG-6 requires headlights, brake lights, dashboard and exhaust to remain visually
> coherent. Independently animated materials drift out of sync and require N tweens.
> **Alternatives:** (a) Per-material tween. (b) One shared uniforms object referenced by every
> patched material.
> **Trade-offs:** (a) is straightforward but is N writes per frame and N chances to desynchronize.
> (b) requires all vehicle materials to be patched at load, which the hologram material already
> demands anyway.
> **Decision:** (b). One write per frame updates every emissive surface simultaneously, coherence is
> structural rather than maintained by discipline, and the same mechanism carries the spawn
> materialization progress at zero extra cost.

---

## 11. Animation System

### 11.1 The ownership rule

> **Every animatable channel has exactly one writer per frame.**

Violating this produces the single most common class of bug in animated 3D applications: two
systems writing the same property, with the visible result depending on execution order. The scene
graph design in §6.3 makes the rule easy to honour by giving each system its own node.

| Technology        | Owns                                                                                     | Never used for                         |
| ----------------- | ---------------------------------------------------------------------------------------- | -------------------------------------- |
| `AnimationMixer`  | Channels driven by authored GLTF clips (FR-AST-6)                                        | Anything not in a clip                 |
| GSAP              | Scalar timelines with phase choreography — the spawn sequence (FR-SPN-1), engine staging | Writing `Object3D` transforms directly |
| Springs / damping | Every continuous transform: doors, rotation, hologram anchor, idle float                 | Discrete sequences                     |
| React Spring      | DOM/HUD transitions only, if at all                                                      | Anything inside the canvas             |

### 11.2 GSAP usage

> **ADR-8 — GSAP timelines are paused and advanced manually by the orchestrator**
> **Why:** GSAP drives its own `requestAnimationFrame` ticker. Left alone, HoloGarage would have two
> independent RAF loops racing, with tween updates landing at unpredictable points relative to the
> render — producing tearing between the spawn effect and the frame it belongs to.
> **Alternatives:** (a) Let GSAP run its own ticker. (b) Add R3F's clock to `gsap.ticker`. (c)
> Create timelines paused and drive them from the orchestrator with `timeline.time(t)`.
> **Trade-offs:** (a) is zero-effort but gives up frame coherence and makes pausing the app awkward.
> (b) is closer but still leaves GSAP in charge of ordering. (c) requires one line per timeline.
> **Decision:** (c). There is exactly one clock in the application. This also makes the spawn
> sequence scrubbable for debugging and trivially pausable, and it is what makes FR-SPN-3
> (interruption-safe spawn) implementable — the sequence advances on our terms.

GSAP is used where it is genuinely the right tool: the spawn sequence is six phases with distinct
easings over precise time windows (spec §7.4), which is exactly what a timeline expresses well and
what hand-rolled easing code expresses badly. It writes to a plain `{ progress }` object; the spawn
system reads that object and writes the uniforms. GSAP never touches the scene graph.

### 11.3 Springs and damping

A small motion vocabulary in `animations/` provides frame-rate-independent exponential damping and
critically-damped springs operating on scalars, `Vector3`s and `Quaternion`s, all mutating in place.

Frame-rate independence is non-negotiable: naive `current += (target - current) * 0.1` produces
different motion at different frame rates, so the app would feel different on a 144 Hz monitor. The
damping formulation is exponential in `dt`, which makes behaviour identical regardless of frame
rate.

React Spring is deliberately excluded from the render loop: it is a React-oriented library whose
value is declarative animation of component props, and pulling it into `useFrame` would add
allocation and indirection for something a dozen lines of pure math do better.

---

## 12. Effects Pipeline

### 12.1 Order

```mermaid
flowchart LR
    A[Scene render<br/>HDR, linear] --> B[Depth of Field]
    B --> C[Bloom<br/>luminance threshold > 1.0]
    C --> D[Vignette]
    D --> E[ACES Filmic tone mapping]
    E --> F[Output — sRGB]
```

Ordering rationale:

- **DoF before bloom** so out-of-focus emissives bloom with their blurred footprint. Reversed, sharp
  bloom halos would sit on blurred geometry — a distinctly cheap look.
- **Bloom before tone mapping**, operating on HDR linear values. Bloom applied after tone mapping
  works on already-compressed values and produces the flat grey haze that NFR-VIS-1 explicitly
  rejects.
- **Tone mapping last** (NFR-VIS-5), so nothing downstream reintroduces clipping.

> **ADR-9 — Luminance-threshold bloom, not selective bloom**
> **Why:** NFR-VIS-1 requires bloom on emissives and specular highlights only.
> **Alternatives:** (a) `SelectiveBloom` with a dedicated layer. (b) Standard bloom with a luminance
> threshold above 1.0, relying on emissive intensities being authored in HDR.
> **Trade-offs:** (a) gives exact control over what blooms, but requires a second render pass of the
> scene into a separate buffer — roughly doubling the scene render cost against an 8 ms budget. (b)
> is one pass but requires disciplined HDR authoring: anything meant to bloom must exceed 1.0, and
> nothing else may.
> **Decision:** (b). The discipline is already imposed by ADR-7's shared emissive uniform, so the
> only surfaces exceeding 1.0 are exactly the ones intended to bloom. Spending 8 ms of budget to buy
> control we already have would be a poor trade. Revisit only if a case appears that the threshold
> genuinely cannot express.

### 12.2 Hologram material

> **ADR-10 — Patch `MeshPhysicalMaterial` via `onBeforeCompile`, not a custom `ShaderMaterial`**
> **Why:** NFR-VIS-3 wants fresnel rim, scanlines and depth-aware transparency, while the spec also
> requires glass reflections, IBL from the lightformer environment, fog integration and tone mapping.
> **Alternatives:** (a) A fully custom `ShaderMaterial`. (b) Patch the standard physical material.
> **Trade-offs:** (a) gives total shader freedom but means reimplementing image-based lighting, fog,
> tone mapping and shadow reception from scratch — hundreds of lines of shader code duplicating
> Three.js, and re-breaking on every Three.js upgrade. (b) constrains us to injection points in the
> existing shader chunks, which is fiddly and version-sensitive in its own way.
> **Decision:** (b). Everything the spec asks for — a fresnel term, a scanline term, a dissolve
> threshold — is additive over a standard lit result. Rebuilding the entire PBR pipeline to add
> three terms would be a large amount of high-risk work to reach a worse place. The patch is
> centralized in one `MaterialPatcher` so a Three.js upgrade has exactly one point of impact.

The shared uniforms object (ADR-7) carries `uMaterialize` (0→1 spawn progress), `uEngineIntensity`,
`uFresnelPower`, `uScanlineDensity` and `uTime`. All patched materials reference the _same_ object,
so one write per frame updates the entire vehicle.

### 12.3 Particles

Two systems, one draw call each (NFR-PRF-4):

| System        | Purpose                                 | Implementation                                                                                                                                                                                                      |
| ------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ambient field | Environmental floating motes (FR-CAM-4) | Static `Points` with per-particle phase attributes; motion computed in the vertex shader from `uTime`. Zero CPU cost per frame                                                                                      |
| Spawn system  | Gather → spiral → converge (FR-SPN-1)   | `Points` whose per-particle _target_ positions are sampled from the loaded vehicle's actual surface via `MeshSurfaceSampler` at load time; the vertex shader interpolates start → spiral → target by `uMaterialize` |

Sampling the real mesh surface means particles converge into the vehicle's actual silhouette rather
than a generic cloud — a real implementation of the spec's intent, and it costs nothing at runtime
because sampling happens once at load and the animation is entirely GPU-side.

---

## 13. Performance Architecture

### 13.1 Clock separation

| Clock            | Rate                                  | Runs on       | Work                                             |
| ---------------- | ------------------------------------- | ------------- | ------------------------------------------------ |
| Inference        | 30 Hz                                 | Worker thread | Landmark detection, One Euro filtering           |
| Render           | 60 Hz                                 | Main thread   | Reconstruction, gestures, intents, systems, draw |
| Telemetry        | 10 Hz                                 | Main thread   | Store writes for HUD (FR-HUD-4)                  |
| Quality sampling | 1 Hz evaluation over a rolling window | Main thread   | Tier hysteresis                                  |

The main thread never waits on inference. If a sample is late, the reconstructor continues from the
buffer it already has and confidence decays — degradation is gradual rather than a stall.

### 13.2 Memory strategy

NFR-PRF-2 demands zero allocation in the hot path. Concretely:

| Mechanism                    | Application                                                                 |
| ---------------------------- | --------------------------------------------------------------------------- |
| Module-scope scratch objects | Shared `Vector3`/`Quaternion`/`Matrix4` temporaries in math-heavy functions |
| Struct-of-arrays             | Landmarks as flat `Float32Array`s, not arrays of objects                    |
| Output parameters            | Recognizers and math helpers write into caller-supplied structs             |
| Object pools                 | Intents, raycast results, gesture scores                                    |
| Transferable recycling       | Worker sample buffers returned for reuse (§4.4)                             |
| No closures in `useFrame`    | Bound methods, resolved once                                                |

**Enforced rule: no `new` in any function reachable from the orchestrator.** Reviewed at Milestone
15 with an allocation profile over a 60-second session; the acceptance bar is a flat retained-heap
graph and no GC pause exceeding 5 ms (NFR-PRF-3).

### 13.3 Lazy loading

Vite code-splits the tracking stack (MediaPipe WASM + worker) and the vehicle pipeline (GLTF +
decoders) away from the initial bundle. The environment renders from the entry chunk alone, which is
what makes FR-BOOT-1 and the 4 s time-to-ready budget (FR-BOOT-5) reachable despite several
megabytes of vendored model assets.

### 13.4 GPU strategy

| Concern     | Approach                                                                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draw calls  | One per particle system; vehicle materials shared where the GLTF permits                                                                                   |
| Shadows     | Only the key light casts. Map sized to need, not to a round power of two                                                                                   |
| Reflections | `MeshReflectorMaterial` on the floor with blur and a reduced-resolution target — mirror-sharp reflections are both expensive and cheap-looking (NFR-VIS-4) |
| Pixel ratio | Clamped by quality tier; never uncapped on high-DPI displays                                                                                               |
| Overdraw    | Fog and transparency are the main risks; the hologram material writes depth in its solid phase to limit transparent overdraw                               |
| Textures    | KTX2/Basis where the source asset provides them (NFR-PRF-5)                                                                                                |

### 13.5 Quality tiers

`QualityController` maintains a rolling window of frame times and evaluates p90, not mean — mean
frame time hides exactly the periodic spikes that users perceive as stutter.

| Rule                         | Value                                   | Why                                                               |
| ---------------------------- | --------------------------------------- | ----------------------------------------------------------------- |
| Demote                       | p90 > 18 ms sustained 3 s               | Confirms a real problem, not one bad frame                        |
| Promote                      | p90 < 12 ms sustained 10 s              | Asymmetric: promotion demands far more evidence than demotion     |
| Min interval between changes | 5 s                                     | Prevents visible thrash                                           |
| Sticky floor                 | After 2 demotions, no further promotion | Guarantees termination, satisfying NFR-PRF-8's "never oscillates" |
| User override                | Pins the tier, disables automation      | The user's explicit choice outranks the heuristic                 |

---

## 14. Error Handling

### 14.1 Model

Faults are **typed, registered, and non-fatal by default**. A subsystem reports a fault; it does not
decide what happens to the application. The `FaultRegistry` (in `diagnosticsSlice`) holds the
current set, and the UI renders it.

```ts
interface Fault {
  code: FaultCode; // CAMERA_DENIED, TRACKING_UNAVAILABLE, VEHICLE_INVALID, …
  severity: 'fatal' | 'degraded' | 'warning';
  message: string; // user-facing, specific
  detail?: string; // developer-facing
  recovery?: () => void; // present when retry is meaningful
}
```

Only `fatal` blocks the experience, and only the capability gate produces it. Everything else
degrades.

### 14.2 Degradation matrix

| Failure                  | Severity  | Behaviour                                         | Requirement         |
| ------------------------ | --------- | ------------------------------------------------- | ------------------- |
| Camera denied            | degraded  | Environment fully live; retry offered             | FR-BOOT-3, FR-ERR-1 |
| Camera busy / absent     | degraded  | Specific message per cause                        | FR-ERR-1            |
| Tracking model fails     | degraded  | Scene interactive; status `UNAVAILABLE`           | FR-ERR-2            |
| Worker fails to start    | warning   | Automatic fallback to main-thread source (ADR-2)  | NFR-PRF-1           |
| Vehicle model missing    | degraded  | Named HUD state; garage renders empty _by design_ | FR-ERR-3            |
| Vehicle model invalid    | degraded  | Validation report surfaced with what failed       | FR-AST-7            |
| Individual parts missing | warning   | Only the dependent features disable               | FR-AST-7            |
| Tracking lost            | —         | Grace period, `Dormant`, all state retained       | FR-TRK-4, FR-STA-1  |
| WebGL context lost       | degraded  | Composer rebuilt, orchestrator resumed            | FR-ERR-4            |
| Audio blocked            | warning   | Silent; unlocks on next user gesture              | FR-AUD-1            |
| Frame budget exceeded    | warning   | Automatic tier demotion                           | NFR-PRF-8           |
| WebGL2 / WASM absent     | **fatal** | Capability gate naming the missing feature        | NFR-PLT-4           |

The governing principle: **the app never shows a blank screen and never shows a generic error.**
Every fault names its specific cause, and everything that can still work, still works.

### 14.3 Boundaries

A React error boundary wraps the HUD and, separately, the canvas. A crash in HUD rendering must not
take down the scene, and vice versa. Uncaught errors inside the frame loop are caught at the
orchestrator, converted to faults, and the offending system is disabled for the session rather than
being allowed to throw sixty times a second.

---

## 15. Consistency Review

Performed against `PROJECT_SPEC.md` v0.1.0 as required.

### 15.1 Spec alignment

Every §6 spatial decision is carried through: metric world units, palm-span normalization, and the
palm frame appear in `PalmFrameBuilder` (§7.1) and are consumed by recognizers as the scale
invariant (§8.3). No spec decision is reversed.

### 15.2 Additions beyond the spec

| Addition                            | Justification                                                               |
| ----------------------------------- | --------------------------------------------------------------------------- |
| `perception/` and `intent/` folders | ADR-1 — required to satisfy FR-REC-3 and FR-GST-14/15                       |
| Worker-based inference              | Implementation of FR-TRK-2/NFR-PRF-1, which the spec required but left open |
| `TemporalPolicy` per consumer       | ADR-5 — the spec forbids jitter without prescribing reconstruction          |
| `Settling` interaction state        | Makes FR-WHL-4 and FR-DOR-4 release behaviour explicit                      |
| Fault severity model                | Structures the spec's §13 requirements into one mechanism                   |

None contradicts the spec; each implements something the spec required without prescribing.

### 15.3 Complexity audit

Deliberately rejected as unnecessary for this system:

| Rejected                            | Why                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- |
| ECS architecture                    | ~12 systems over one composite entity. An ECS would add indirection with no reuse benefit at this scale |
| Event bus / pub-sub between systems | Destroys the deterministic ordering of §6.2, which is a correctness property here                       |
| Redux-style middleware for intents  | The intent queue is ~10 command types drained in one place; middleware would be ceremony                |
| Separate physics engine             | NG-4 excludes vehicle dynamics; wheel inertia is one line of integration                                |
| Custom render pipeline              | R3F + postprocessing meets every §12 requirement                                                        |
| Per-system `useFrame`               | ADR-4 — implicit ordering is a liability                                                                |

Complexity that **is** retained, with justification: the two-clock reconciliation (unavoidable —
it is a physical property of the input), the hot/cold split (buys the entire performance budget),
and the intent seam (buys the extensibility the spec demands).

### 15.4 Boundary check

Verified: `gestures/` has no import path to `models/` or `systems/`; `state/` imports only `types/`;
nothing imports `scene/`; `ui/` has no Three.js import. These are the four properties that keep the
dependency graph acyclic, and each is enforced by lint rule rather than convention.

---

## 16. Requirement Traceability

| Requirement group  | Owning module(s)                                                            |
| ------------------ | --------------------------------------------------------------------------- |
| FR-BOOT-*          | `App`, `CapabilityGate`, `perception/CameraService`, `models/VehicleLoader` |
| FR-TRK-*           | `perception/*`                                                              |
| FR-GST-_, FR-REC-_ | `gestures/*`, `intent/IntentResolver`                                       |
| FR-SPC-*           | `perception/PalmFrameBuilder`, `models/NormalizationPass`                   |
| FR-SPN-*           | `systems/SpawnSystem`, `animations/spawnTimeline`, `scene/SpawnParticles`   |
| FR-SEL-*           | `systems/SelectionSystem`, `models/VehicleRig`                              |
| FR-DOR-*           | `systems/DoorController`, `models/PivotBuilder`                             |
| FR-ENG-*           | `systems/EngineController`, `systems/AudioEngine`                           |
| FR-WHL-*           | `systems/WheelController`                                                   |
| FR-CAM-*           | `scene/CameraRig`, `scene/EnvironmentGroup`, `scene/Effects`                |
| FR-HUD-*           | `ui/*`, `state/diagnosticsSlice`                                            |
| FR-AUD-*           | `systems/AudioEngine`                                                       |
| FR-AST-*           | `models/*`                                                                  |
| FR-STA-*           | `state/*`, `systems/SelectionSystem`                                        |
| FR-ERR-*           | `FaultRegistry`, all subsystems as reporters                                |
| NFR-PRF-*          | `FrameOrchestrator`, `QualityController`, `utils/pooling`                   |
| NFR-VIS-*          | `scene/Effects`, `models/MaterialPatcher`                                   |
| NFR-PLT-*          | `CapabilityGate`                                                            |

No requirement group is unowned.

---

## 17. Future Extensibility

Each future capability has a pre-identified seam. None requires restructuring.

| Future capability              | Seam                                                                                                           | What changes                                                                                                                                                                      |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Multiple vehicles**          | `VehicleRegistry` keyed by ID, holding the asset path plus its part-pattern and pivot overrides                | A config entry per vehicle. Controllers bind to a `VehicleRig` and are already vehicle-agnostic (G-4)                                                                             |
| **AR / WebXR mode**            | `HandTrackingSource` interface (ADR-2)                                                                         | A third implementation backed by WebXR hand input. `HandFrame` is already metric (FR-SPC-2), which is precisely what XR provides — so gestures, intents and systems are untouched |
| **Voice commands**             | `IntentQueue`                                                                                                  | A voice module emits the same `Intent` values. Because intents are the seam, voice needs no gesture-layer or system-layer changes at all                                          |
| **Gesture packs**              | `GestureRegistry`                                                                                              | Register additional recognizers; the evaluator already handles arbitrary recognizer sets and both hands (§8.4)                                                                    |
| **Two-hand scale (FR-GST-13)** | Evaluator already receives both `HandFrame`s                                                                   | One recognizer plus one intent type                                                                                                                                               |
| **Plugin architecture**        | A `Plugin` interface contributing recognizers, intent handlers, systems and scene nodes, registered at startup | The four extension points already exist as arrays; a plugin is a bundle of entries in them                                                                                        |

The consistent pattern: extension happens by **adding entries to registries**, never by modifying
existing subsystems. That property is a direct consequence of the intent seam (§1.2) and is the main
reason it exists.

---

## 18. Open Items Carried Forward

Unchanged from the spec, restated so they are not lost:

All three were resolved on 2026-07-29 and are recorded in `CHANGELOG.md`.

| ID   | Item                                           | Resolution                                                                                                                          |
| ---- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| OD-1 | No vehicle GLTF available                      | No fabricated geometry and no development proxy. The full pipeline is built; absent a model the loader fails with named diagnostics |
| OD-2 | Vendor `hand_landmarker.task` locally          | Approved. Vendored in Milestone 6; no runtime CDN dependency                                                                        |
| OD-3 | Confirm project location and model drop folder | `C:\Scripts\hologarage`; assets from `C:\Scripts\Koeniggsegg`                                                                       |

New architectural items requiring validation during implementation:

| ID   | Item                                                                                                                                    | Validated in |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| AV-1 | `MediaStreamTrackProcessor` + MediaPipe GPU delegate in a worker with `OffscreenCanvas` — confirm viability; fall back per ADR-2 if not | Milestone 6  |
| AV-2 | R3F priority interaction with `EffectComposer` — confirm orchestrator at 0 and composer at 1 behaves as designed                        | Milestone 5  |
| AV-3 | `onBeforeCompile` injection points against the pinned Three.js version                                                                  | Milestone 9  |
| AV-4 | Bloom luminance threshold sufficiency for NFR-VIS-1 without selective bloom                                                             | Milestone 15 |

---

## 19. Amendments

Decisions taken during implementation that change or extend this document. Recorded per
continuous task C-5, so this file stays truthful rather than aspirational.

### Milestone 4

> **ADR-11 — `config/` is a universal leaf, importable by every layer**
> **Why:** §3.2 originally listed `types/` as the only universally importable module. But
> `state/` needs the default quality tier, and `utils/perf.ts` needs the sampling and spike
> constants. Under the original rule those values would have to be threaded in as constructor
> parameters purely to satisfy the linter.
> **Alternatives:** (a) Thread constants through parameters. (b) Duplicate the values at each
> use site. (c) Make `config/` a universal leaf alongside `types/`.
> **Trade-offs:** (a) adds parameters that carry no information — every caller would pass the
> same constant — and obscures which values are tunable. (b) violates the single-source rule
> that `config/` exists to enforce. (c) widens the set of universally-importable modules from
> one to two.
> **Decision:** (c). `config/` imports only `types/` and exports nothing but frozen data, so it
> cannot participate in a cycle — the property that made `types/` safe to exempt applies
> identically here. The layer graph's guarantee is unchanged.

> **ADR-12 — Dependency injection by plain constructor arguments and one explicit container**
> **Why:** Systems own resources with lifetimes independent of React (workers, media streams,
> GPU objects) and must be substitutable in tests.
> **Alternatives:** (a) Module-level singletons. (b) A decorator/reflection DI framework.
> (c) One plain container object built by a plain function, injected through React context, with
> systems receiving dependencies as ordinary constructor arguments.
> **Trade-offs:** (a) is the least code but cannot be disposed, cannot be substituted in tests,
> and makes construction order implicit and unobservable. (b) brings a dependency, a metadata
> compiler flag, and a registration DSL to solve a problem this project does not have — there
> are roughly a dozen services, all constructed in one place. (c) requires the container to be
> passed explicitly.
> **Decision:** (c). It buys the two properties that matter — dependencies visible in every
> signature, and construction substitutable in tests — without importing a framework to achieve
> them. See `systems/services.ts`.
>
> One consequence worth stating: the **fault registry is not injected**. It lives in `state/`
> because `perception/` and `models/` sit below `systems/` in the layer graph and could not
> import a container that constructs them. The store is a sink any layer may import, so putting
> faults there is what keeps the graph acyclic.

**Toolchain constraint (not an architectural change).** TypeScript is pinned to the 5.x line.
TypeScript 7 — the native compiler — is `latest`, but `typescript-eslint` supports `<6.1.0` and
TypeScript 6 is at beta. Forcing 7 would leave a type-aware linter running against an
unsupported compiler, defeating the boundary enforcement of §3.2. Revisit when
`typescript-eslint` supports the native compiler.

### Milestone 5

> **ADR-13 — Frame time is the interval between frame starts, not the orchestrator bracket**
> **Why:** The probe originally measured `beginFrame → endFrame`, which brackets only the
> orchestrator. The effect composer renders afterwards at `useFrame` priority 1, so the entire
> scene render, all post-processing and the wait for vsync fell outside the measurement.
> **How it was found:** running it. The overlay reported 0.20 ms frames and 5000 FPS on a scene
> demonstrably doing real work — it was timing application logic and calling it the frame.
> **Alternatives:** (a) Close the frame from a second `useFrame` at priority 2, after the
> composer. (b) Measure the interval between successive `beginFrame` calls.
> **Trade-offs:** (a) is precise but adds a second subscriber whose ordering relative to the
> composer is exactly the implicit dependency ADR-4 exists to remove. (b) attributes the whole
> cycle — including vsync wait — to the frame, which is arguably _more_ correct: it is what the
> user perceives.
> **Decision:** (b). Stage brackets still measure system CPU separately, so the two questions —
> "how long is a frame" and "where does application time go" — stay independently answerable.

> **ADR-14 — A metric registry, not an overlay that reads subsystems**
> **Why:** The developer overlay must grow with every milestone: inference latency (M6), gesture
> confidence (M7), selected part (M10), door and wheel state (M11–13).
> **Alternatives:** (a) The overlay reads each subsystem directly. (b) Subsystems register
> metric providers; the overlay renders whatever is registered.
> **Trade-offs:** (a) means every milestone edits the overlay, and — fatally — `ui/` would need
> import paths into `perception/` and `gestures/`, which the layer graph forbids. (b) costs one
> small registry.
> **Decision:** (b). The registry lives in `utils/`, so any layer can publish without violating
> the layer graph, and ordering slots are spaced (10, 20, 30…) so a new provider inserts between
> existing ones without renumbering. Adding a metric never touches the overlay.

**`environment` added to the frame order.** GPU-animated effects need elapsed time. Rather than
let each call `useFrame` — scattering the ordering contract and letting two effects observe
different times within one frame — a single `EnvironmentClock` writes every time-driven uniform.
Ambient motes use it now; hologram scanlines and materialization progress will in Milestone 9.

**Deviation — fog is exponential, not raymarched.** FR-CAM-4 asks for volumetric fog.
Raymarching the depth buffer at 1080p is not affordable inside B-2's 8 ms alongside a reflection
pass, a shadow pass and four post effects, and would consume budget Milestones 9–13 need.
`fogExp2` plus the lit mote field delivers the depth cue at effectively zero cost. Recorded as a
deliberate trade, not an oversight; true volumetrics would need their own budget negotiation.

**Deferral — Leva (T-5.12) moved to Milestone 7.** Its purpose is tuning gesture thresholds,
which do not exist yet, and the developer overlay now covers diagnostics. Adding a dependency
with no current consumer would contradict "avoid unnecessary dependencies".

### Milestone 7

> **ADR-15 — A third gesture kind: `channel`**
> **Why:** Wrist roll is orthogonal to hand shape — a wrist can roll while the hand makes any
> pose — and its confidence expresses how _measurable_ the angle is, which is near 1 for any hand
> facing the camera. Registered as a normal continuous gesture it tied with or beat every pose
> recognizer and, being level-driven, suppressed all discrete firing: with wrist roll active,
> `thumbsUp` could never fire.
> **Alternatives:** (a) Lower its priority — ineffective, since ties are only reached when scores
> are equal and its score was simply higher. (b) Derive its confidence from other recognizers'
> scores — couples recognizers and destroys purity (FR-REC-3). (c) Add a kind that is measured
> every frame but never competes for the active slot.
> **Trade-offs:** (c) widens `GestureKind` from two members to three and adds one branch in
> arbitration.
> **Decision:** (c). It matches how the spec actually uses wrist roll — FR-GST-12 applies it as a
> _modifier_ to whatever is selected, not as a gesture in its own right. Consumers read
> `evaluator.magnitudeOf('wristRoll')` directly and difference it. Future modifier-style signals
> (two-hand span for scale, FR-GST-13) fit the same category.

> **ADR-16 — Intents are emitted through typed queue methods, never constructed by callers**
> **Why:** `queue.push({ type: 'SPAWN_VEHICLE' })` allocates at the call site on every frame, and
> no amount of pooling inside the queue can recover that. The first implementation warmed a
> 16-object pool that was never acquired from, so `allocated` was permanently flat while the
> resolver allocated on every push — the pool existed, looked correct, and guaranteed nothing.
> **Alternatives:** (a) Keep `push` and trust callers to reuse objects. (b) One wide mutable
> record covering every variant. (c) One pool per intent type behind typed emit methods.
> **Trade-offs:** (a) makes the guarantee unenforceable and untestable. (b) collapses the
> discriminated union — `SPAWN_VEHICLE` would carry a `door` and a `wheel` — so exhaustive
> switching stops working. (c) costs one emit method per intent type.
> **Decision:** (c). Recycling becomes a property the tests can assert by **object identity**,
> which is the one thing a decorative pool cannot fake. `MutableIntent` strips `readonly` one
> level into object-valued fields so pooled `GRAB_UPDATE` vectors can be refilled rather than
> reallocated; consumers still receive the readonly `Intent` view.

**Store discipline restored in `perception/`.** `PerceptionSystem` was writing three Zustand
values every frame at render cadence, which is ~180 store notifications a second and defeated the
10 Hz telemetry throttle (`sampleAge` changes every frame, so the "skip if unchanged" guard never
held). Continuous values now go into a hot `TrackingSignals` record that `TelemetrySystem` samples
at 10 Hz; the discrete values that genuinely belong in cold state are written only when they
change. This restores ADR-3 and FR-HUD-4, and leaves exactly one system writing telemetry.

**The gesture pipeline is now wired into the frame loop.** `GestureSystem` (stage `gestures`) and
`IntentSystem` (stage `intent`) are registered in the composition root. They ran nowhere before,
so the recognizer layer existed but was never executed and gesture confidence could not reach the
developer overlay. `GestureSystem` reads hands through `TrackingRuntime` rather than holding a
`PerceptionSystem` reference, because perception is constructed asynchronously once the camera
resolves while the gesture stage registers at startup — the orchestrator's ordered list, not
construction order, decides execution order (ADR-4).

**MediaPipe moved out of the entry chunk.** `MainThreadTrackingSource` imported
`@mediapipe/tasks-vision` statically, pulling ~44 KiB gzipped into the initial bundle for a
fallback path that only runs when the worker source is unavailable — and the worker already
carries its own copy in its own chunk. Now imported dynamically, restoring §13.3. Entry fell from
391.1 KiB to 346.9 KiB gzipped.

**`format:check` added to `npm run verify`.** The gate omitted it, which is how 23 files reached
the repository violating the configured Prettier style. That omission dated from Milestone 4.

### Milestone 15

The product became camera-first, and the pipeline met real hands. What in this document that changed:

| Section          | Says                                             | Now                                                                                                       |
| ---------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| §2.1, §4.1, §6.3 | Environment, floor, fog, particles, camera drift | A `<video>` behind a transparent canvas; three lights; a fixed camera. The modules remain, unmounted      |
| §4.4, AV-1       | Module worker with `OffscreenCanvas`             | A **classic** worker reading a transferred `ReadableStream<VideoFrame>` ([why](src/perception/README.md)) |
| §4.4, §7, §13.1  | One Euro filter in the worker                    | Not wired. Interpolation and damping do the smoothing                                                     |
| §7.3             | Tracking loss is a 500 ms pause                  | Presence itself expires after 200 ms without a sample; the car then holds its place for the 500 ms        |
| §9               | Point, select, then grab a part                  | Dormant. A pinch holds the car, read directly from the evaluator by `HologramAnchorSystem`                |
| §10.1            | Load, resolve, validate, normalize, patch        | Adds a merge step after validation (`mergeByMaterial.ts`)                                                 |
| §12.1            | DoF → Bloom → Vignette → ACES                    | Bloom → ACES                                                                                              |
| §13.4            | Reflections, shadow map                          | Neither                                                                                                   |

> **ADR-17 — Hands are placed by casting through the scene camera**
> **Why:** a fixed image-to-metres scale matches the picture at one window shape only, because the feed
> is cropped to fill the window.
> **Alternatives:** (a) letterbox the feed, making the scale constant; (b) recalibrate the scale per
> window size; (c) undo the crop, then cast through the camera onto a plane.
> **Decision:** (c), in `systems/stageProjection.ts`. It is exact at every shape and has nothing to
> calibrate. The cost is that systems now read the scene camera, published through `Stage`.

> **ADR-18 — Merge meshes at load, not in the offline adapter**
> **Why:** 660 draw calls for a car with 19 materials.
> **Alternatives:** (a) merge in `build/adaptVehicle.mjs`; (b) merge in `VehicleLoader`.
> **Trade-offs:** (a) makes the file smaller and the load faster, but only for models that go through the
> adapter, and ends its guarantee that vertex data passes through byte for byte. (b) costs a fraction of
> the load on every visit.
> **Decision:** (b). Any conforming model benefits, which is what the vehicle-agnostic loader is for.

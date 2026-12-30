# Guide

How HoloGarage works, explained from the beginning. You need some JavaScript; you do not need to
know computer vision, 3D graphics or React.

- To **run** it, read [README.md](README.md).
- To **tune gestures**, read [GESTURES.md](GESTURES.md).
- For the full reasoning behind the design, read [ARCHITECTURE.md](ARCHITECTURE.md).

---

## 1. The whole thing in one picture

You hold up your hand, a car appears over it. Between those two events:

```mermaid
flowchart LR
    CAM[Webcam] -->|video frames| MP[MediaPipe<br/>in a worker]
    MP -->|21 points per hand| BUF[SampleBuffer<br/>smooths time]
    BUF -->|HandFrame| REC[Recognizers<br/>what pose is this?]
    REC -->|scores| EV[Evaluator<br/>is it deliberate?]
    EV -->|gesture| INT[Intent<br/>what does it mean?]
    INT -->|SPAWN_VEHICLE| SYS[Systems<br/>do it]
    BUF -->|palm position| SYS
    SYS --> SCENE[Three.js scene]
    CAM -->|same video| BG[Video element<br/>behind the canvas]
```

Each arrow is a boundary: the box on the right knows nothing about how the box on the left works.
That is why there can be a scripted hand (`src/dev/ScriptedHandSource.ts`) that drives the entire
app with no camera — it produces the same thing MediaPipe does, and nothing downstream can tell.

## 2. Finding a hand: MediaPipe and landmarks

MediaPipe is a neural network from Google. Give it an image, and for each hand it returns 21
**landmarks**: the wrist, and four points along each finger.

```mermaid
flowchart TB
    W((0 wrist)) --- T2((2 thumb base)) --- T4((4 thumb tip))
    W --- I5((5 index knuckle)) --- I8((8 index tip))
    W --- M9((9 middle knuckle)) --- M12((12 middle tip))
    W --- R13((13 ring knuckle)) --- R16((16 ring tip))
    W --- P17((17 pinky knuckle)) --- P20((20 pinky tip))
```

It returns them twice, and the difference matters throughout the code:

| Kind                | Units                       | Good for                      | Useless for                 |
| ------------------- | --------------------------- | ----------------------------- | --------------------------- |
| **Image** landmarks | 0–1 across the picture      | _where_ the hand is on screen | real distances              |
| **World** landmarks | metres, centred on the hand | the hand's _shape_            | where it is — always ~0,0,0 |

So finger poses are judged on world landmarks, and the car is placed using image landmarks.

**Why a worker?** Recognizing a hand takes 10–30 ms. The screen redraws every 16.7 ms. On one thread
the picture would stutter with every inference, so MediaPipe runs on another. If a browser cannot do
that, the app falls back to the main thread and says so in the diagnostics.

Moving video into a worker has sharp edges; they are written down in
[`src/perception/README.md`](src/perception/README.md).

## 3. Two clocks

Hands are measured about 30 times a second. The screen draws 60 times. If the car only moved when a
measurement arrived, it would visibly step.

`SampleBuffer` keeps the last two measurements and **interpolates**: it draws the hand partway
between them. The cost is being about one measurement (33 ms) behind, which is not noticeable; the
stepping was.

```mermaid
sequenceDiagram
    participant W as Worker (30 Hz)
    participant B as SampleBuffer
    participant S as Screen (60 Hz)
    W->>B: hand at x = 10
    W->>B: hand at x = 20
    S->>B: where now?
    B-->>S: 10
    S->>B: where now?
    B-->>S: 15
    W->>B: hand at x = 30
    S->>B: where now?
    B-->>S: 20
```

It also **forgets**. A hand with no new measurement for 200 ms is gone. Without that rule a hand that
left the picture stayed frozen in its last pose, still gesturing.

## 4. Recognizing a gesture

Two separate questions, answered in two separate places.

**"What does this hand look like right now?"** is a _recognizer_: a pure function from one hand to a
confidence between 0 and 1. A finger is extended if its tip is far from its knuckle. Far compared to
what? Compared to the size of the hand, so the answer is the same up close and across the room.

**"Did they mean it?"** is the _evaluator_. Hands pass through many shapes on the way to the one
intended, so it adds:

- **Arbitration** — one winner at a time.
- **Hysteresis** — harder to start than to stop. With a single threshold, a score hovering on the line
  would switch on and off many times a second.
- **Hold** — the pose must last (260 ms for an open palm).
- **One shot** — it fires once, not sixty times a second.

```mermaid
stateDiagram-v2
    [*] --> Nothing
    Nothing --> Holding: score passes detection threshold
    Holding --> Nothing: score falls below release threshold
    Holding --> Fired: held long enough
    Fired --> Nothing: pose released
    Fired --> Fired: still holding, no repeat
```

Keeping recognizers free of time and state is what lets them be tested on photographs.

## 5. From gesture to action: intents

`IntentResolver` translates "open palm" into `SPAWN_VEHICLE`. Systems respond to intents and never see
gestures. If you wanted a voice command to spawn the car, you would emit `SPAWN_VEHICLE` from it and
change nothing else.

Pinching is the exception: it is a continuous grip rather than an event, so `HologramAnchorSystem`
reads its strength directly, along with the angle of the wrist.

## 6. Drawing: Three.js and React Three Fiber

**Three.js** draws 3D with the graphics card. You build a tree of objects, add lights and a camera,
and ask it to render. **React Three Fiber** lets that tree be written as React components.

They split the work strictly: React decides _what exists_, Three.js systems decide _where it is this
frame_. Nothing that changes every frame goes through React state, because re-rendering components 60
times a second is slow and makes garbage.

The car sits in a chain of nodes, and each has exactly one owner:

```mermaid
flowchart LR
    A[HologramAnchor<br/>where a pinch put it] --> F[FloatOffset<br/>gentle bob]
    F --> O[VehicleOrientation<br/>wrist turn, engine shake]
    O --> N[Normalization<br/>makes any model 35 cm long]
    N --> G[the model]
    G --> W[wheels ×4]
```

Two systems moving the same node would overwrite each other. Two systems moving a parent and a child
simply add up.

All systems run from a single per-frame callback in a fixed order (`FRAME_ORDER` in
`FrameOrchestrator.ts`): hands, then gestures, then intents, then movement. Reading that array tells
you what happens in a frame.

## 7. Putting the car on the hand

The car appears over your palm and then stays put. A pinch moves it by as much as the hand moves, times
1.5, from wherever the hand happens to be.

The camera feed is an ordinary `<video>` filling the window, with a transparent 3D canvas on top.
Lining them up takes three corrections, all in `stageProjection.ts`:

1. **Mirror.** The feed is flipped so it behaves like a mirror. The hand position has to be flipped
   the same way.
2. **Crop.** The video fills the window with `object-fit: cover`, so its edges are cut off — by how
   much depends on the window. A hand at 40% of the image is not at 40% of the window.
3. **Perspective.** A window position is a _direction_ from the 3D camera. Follow it until it meets an
   imaginary sheet of glass 15 cm in front of the scene's centre, and that is where the hand is.

**Raycasting** is that last step used in general: shoot a line from a point and see what it hits. The
dormant selection system uses it to work out which part a finger points at.

## 8. Moving nicely: damping and springs

The car does not jump to the hand. Every frame it covers a _fraction_ of the remaining distance —
**damping**. It starts quickly, arrives softly, and swallows tracking jitter.

The fraction is computed from elapsed time (`animations/damp.ts`), not fixed per frame. A fixed
"10% per frame" would be twice as fast on a 120 Hz screen.

The doors, hood and engine cover use a **spring** instead: something with momentum that settles, so
closing them halfway through opening looks natural.

## 9. The hologram effect

A **shader** is a small program that runs on the graphics card for every pixel. `MaterialPatcher.ts`
inserts a few lines into Three.js's own car-paint shader rather than replacing it, so lighting keeps
working:

- **Dissolve.** Each pixel knows its height up the car. While spawning, pixels above a rising line are
  thrown away, and those near the line glow.
- **Rim light.** Surfaces seen edge-on glow blue.
- **Scanlines.** Thin bands drifting upward.
- **Engine.** One number, 0 to 1, brightens the lights.

Then **bloom** makes very bright pixels bleed into their neighbours, and **tone mapping** squeezes the
result into the range a screen can show.

The spawn itself is a one-second GSAP timeline. GSAP normally runs on its own clock; here it is paused
and moved by the frame loop, so there is only one clock.

The particles that gather first are the same trick on another shader. Each has a random spot on the car's
surface and works out its own path there on the graphics card (`src/scene/SpawnParticles.tsx`).

The sound is made the same way, from rules rather than recordings. A V8 at idle fires about 63 times a
second, which is a low note; `src/systems/engineVoice.ts` builds that note, roughens it, and bends its
pitch through the start.

## 10. How it stays fast

A 60 FPS frame is 16.7 ms. The ideas that mattered, with measurements in
[OPTIMIZATION.md](OPTIMIZATION.md):

- Ask the graphics card fewer, bigger questions. 660 little meshes became about 40 draw calls.
- Do not allocate memory every frame; the clean-up pauses are visible.
- Measure before changing anything. Two of the largest costs here were not where they were assumed to
  be.

## 11. Extending it

| To…                      | Change                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Turn a gesture on or off | `ACTIVE_GESTURES` in `config/gesture.config.ts`                                                                       |
| Make a gesture easier    | `GESTURE_PARAMS`, same file — see [GESTURES.md](GESTURES.md#tuning)                                                   |
| Add a gesture            | [GESTURES.md](GESTURES.md#adding-a-gesture-fr-gst-14)                                                                 |
| Use another car          | Replace `public/models/agera.glb`; adjust `PART_PATTERNS` in `config/vehicle.config.ts` if its part names are unusual |
| Change how the car sits  | `displayYaw` and `displayPitch` in `config/vehicle.config.ts`                                                         |
| Change where it floats   | `hologramOffset` in `config/spatial.config.ts`                                                                        |
| Add something per-frame  | A class with `update(delta)`, an id in `FRAME_ORDER`, registered in `systems/services.ts`                             |

ESLint enforces which folder may import which. If it rejects an import, the message says what is
allowed; [ARCHITECTURE.md §3.2](ARCHITECTURE.md) says why.

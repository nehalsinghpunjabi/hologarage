# HoloGarage

**[Try it live at hologarage.vercel.app](https://hologarage.vercel.app)** in Chrome or Edge, with a webcam.

Hold your open palm up to the webcam and a holographic Koenigsegg Agera RS materializes above it. Pinch
to pick it up and move it. No keyboard, mouse or controller.

| Do this               | And                                                              |
| --------------------- | ---------------------------------------------------------------- |
| 🖐 **Open palm**      | the car appears                                                  |
| 🤏 **Pinch**          | you are holding it: drag to move it, twist your wrist to turn it |
| 👍 **Thumbs up**      | the engine starts                                                |
| 🙌 **Two open palms** | doors, hood and engine cover open; again to close them           |
| ✊ **Hold a fist**    | the car goes away                                                |

Browser only. No backend. The video never leaves your device.

**Status:** all 16 milestones are closed, with some features waived rather than built. [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) lists every one. The
gestures work on photographs of real hands; they have not yet been measured on a live webcam.

---

## Requirements

|          |                                                                                          |
| -------- | ---------------------------------------------------------------------------------------- |
| Browser  | Chrome or Edge 120+ (Chromium). Firefox and Safari fail gracefully but are not supported |
| Graphics | WebGL 2 with hardware acceleration                                                       |
| Runtime  | WebAssembly with SIMD                                                                    |
| Hardware | A webcam. Integrated graphics are enough                                                 |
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

Then open http://localhost:5173 and allow the camera. `localhost` is a secure context, which the camera
API requires — serving over plain `http://` on any other host will not work.

## Deploying to Vercel

Import the repository at [vercel.com/new](https://vercel.com/new) and press **Deploy**. `vercel.json` holds
every setting, and there are no environment variables. Vercel serves over HTTPS, which the camera needs.

## Troubleshooting

| Problem                                   | Try                                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| "Camera permission was denied"            | Allow the camera from the icon in the address bar, then press **Retry**                                                        |
| "Another application is using the camera" | Close Zoom, Teams, OBS or the Camera app                                                                                       |
| `Hands` stays at —                        | More light, and keep the whole hand in view, about 40–80 cm away                                                               |
| A gesture will not register               | Open **Diagnostics** and watch its confidence — [GESTURES.md § Tuning](GESTURES.md#tuning)                                     |
| Low frame rate                            | Check the browser is using the graphics card (`chrome://gpu`); quality drops by itself, and laptops are much slower on battery |
| MediaPipe fails to load after an update   | `npm run vendor:mediapipe`                                                                                                     |

## Scripts

| Script                     | Purpose                                                                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`              | Development server                                                                                                                       |
| `npm run build`            | Type-check, then production build with bundle-budget enforcement                                                                         |
| `npm run typecheck`        | Strict TypeScript, app and build tooling                                                                                                 |
| `npm run lint`             | ESLint, zero-warning policy, including architectural boundary rules                                                                      |
| `npm run test`             | Unit tests (Vitest)                                                                                                                      |
| `npm run perf`             | Production build with instrumentation retained plus a treemap at `stats.html`. Serve it and open `/?gate` for a scripted performance run |
| `npm run vendor:mediapipe` | Re-copy MediaPipe's runtime into `public/`; also runs after `npm install`                                                                |
| `npm run verify`           | Everything above, in order. This is the milestone gate                                                                                   |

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
Agera merges its steering wheel and exhaust into larger meshes, so those features are off. Its doors, hood and
engine cover were merged too; `build/splitPanels.mjs` separated them.

## Documentation

| Document                                       | Contents                                                             |
| ---------------------------------------------- | -------------------------------------------------------------------- |
| [GUIDE.md](GUIDE.md)                           | How it all works, from the beginning. Start here                     |
| [GESTURES.md](GESTURES.md)                     | The gestures, how to tune them, how to add one                       |
| [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)   | What does not work, and whether the cause is asset, hardware or code |
| [OPTIMIZATION.md](OPTIMIZATION.md)             | What made it fast, with before and after                             |
| [ROADMAP.md](ROADMAP.md)                       | What could come next, and where it plugs in                          |
| [ARCHITECTURE.md](ARCHITECTURE.md)             | Module boundaries, data flow and design decisions                    |
| [ASSET_VALIDATION.md](ASSET_VALIDATION.md)     | The car model: inspection, adaptation, what it lacks                 |
| [CHANGELOG.md](CHANGELOG.md)                   | What changed, and why                                                |
| [PROJECT_SPEC.md](PROJECT_SPEC.md)             | The original requirements                                            |
| [PERFORMANCE_BUDGET.md](PERFORMANCE_BUDGET.md) | 18 measurable budgets                                                |
| [TASKS.md](TASKS.md)                           | The original implementation plan                                     |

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

## Credits

[2015 Koenigsegg Agera RS](https://sketchfab.com/3d-models/2015-koenigsegg-agera-rs-1909b03f6f5041aba88426a4bde560b9)
by [Ddiaz Design](https://sketchfab.com/ddiaz-design), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Modified: the wheels, calipers, doors, hood and
engine cover were separated so that they can move.

Hand tracking by [MediaPipe](https://github.com/google-ai-edge/mediapipe), Apache 2.0.

An unofficial fan project, not affiliated with Koenigsegg.

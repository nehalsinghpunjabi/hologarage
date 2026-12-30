# Known Limitations

What does not work, why, and what it would take. Separated by cause, because the distinction
matters: an asset limitation is fixed in Blender, a software limitation is fixed in code, and a
hardware limitation is fixed by running the app on a machine with a webcam.

---

## Asset limitations

These are properties of the supplied `2015_koenigsegg_agera_rs.glb`, not of HoloGarage. Every one
of them disables itself through `ContractValidator` and reports the reason in the HUD and the
developer overlay. **Dropping in a model that provides the missing parts enables the feature with
no code change** — that is what the contract-first loader exists for.

| Feature                                 | Status   | Cause                                                                                                                                                                                                                                         |
| --------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Door interaction (FR-DOR-*, FR-GST-6/7) | Disabled | The asset merges both doors into the paint, carbon, glass and interior meshes. Assigning them is a labelling decision across four materials, and the Agera's dihedral synchro-helix motion needs an authored clip the asset does not contain. |
| Steering-wheel animation                | Disabled | Merged into `Interior_Geo_lodA` (32,746 triangles, one mesh).                                                                                                                                                                                 |
| Exhaust glow (FR-ENG-2)                 | Disabled | Merged into the body carbon meshes.                                                                                                                                                                                                           |
| Staged brake lights (FR-ENG-2)          | Partial  | Front and rear lights share one mesh, so headlights and brake lights cannot be lit in sequence. All lights currently rise together.                                                                                                           |

`ASSET_VALIDATION.md` §5 specifies the Blender work — roughly 5–8 hours — and re-running
`node build/adaptVehicle.mjs` afterwards re-applies the wheel and caliper clustering.

**What does work on this asset:** body, four independently separated wheels with correct axle
pivots, four brake calipers, combined lights, materialization, selection, engine, and vehicle
rotation.

---

## Hardware limitations

The development environment has no webcam and no compositing browser surface, so these are
implemented and unit-tested but **not yet confirmed against real input**.

| Item                                   | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gesture threshold tuning               | Recognizers are verified against synthetic fixtures for logic, discrimination, invariance and noise tolerance. Whether 0.70 is the right detection threshold for real hands needs recorded MediaPipe landmarks.                                                                                                                                                                                                                                                                                                             |
| World-landmark z-axis sign             | `openPalm` tests `\|normal.z\|`, which accepts the back of the hand. A signed test would be tighter, but guessing the sign would make the gesture fail silently on real input.                                                                                                                                                                                                                                                                                                                                              |
| Interaction-plane calibration          | The image-to-world mapping in `INTERACTION_PLANE` is exact for one camera FOV and one sitting distance. Needs calibrating against the real camera.                                                                                                                                                                                                                                                                                                                                                                          |
| Camera permission, denial, disconnect  | Per-cause DOMException mapping exists. **Denial and recovery are both now exercised**: the app reports the denial, and pressing the real Retry action reopens the stream, selects a source, binds it and clears the stale faults. Physical disconnect mid-session remains unverified.                                                                                                                                                                                                                                       |
| Worker vs main-thread source selection | **Fully verified, including live selection.** Driven with a real `MediaStreamTrack` (from `canvas.captureStream`, which exercises the identical `bind` path a webcam takes), the app selects `worker` and reaches `ready`, and the overlay reports `WORKER`. Worker inference measures **25.7 Hz** vs **13.3 Hz** for the main-thread fallback on the same stream. The fallback gate was verified by removing `MediaStreamTrackProcessor`, which makes `init` refuse by name. Confirmed in dev and in the production build. |
| Hand detection and gesture recognition | **Still unverified — this is the one thing a synthetic stream cannot supply.** Frames, inference, sampling, landmark buffers and the 30 Hz sample path are all confirmed running end to end, but MediaPipe correctly reports `handCount: 0` on synthetic video, so no landmark ever reaches the recognizers. Open Palm, spawn-by-gesture and every threshold in `GESTURES.md` need a real hand in front of a real camera.                                                                                                   |
| B-1 / B-2 / B-4 measurements           | The frame, render and inference budgets need a compositing browser. Only the input pipeline (B-5) has been benchmarked.                                                                                                                                                                                                                                                                                                                                                                                                     |

---

## Benign runtime warnings

Logged so they are not re-investigated as faults.

| Warning                                                                          | Source                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Using NORM_RECT without IMAGE_DIMENSIONS is only supported for the square ROI`  | MediaPipe internal, emitted once per graph start on non-square input (640×480). The Tasks API gives no way to supply `IMAGE_DIMENSIONS`. Worth re-checking against real hands if landmark projection looks skewed. |
| `THREE.Clock: This module has been deprecated`                                   | Raised inside a dependency, not our code.                                                                                                                                                                          |
| `THREE.WebGLShadowMap: PCFSoftShadowMap has been deprecated. Using PCFShadowMap` | three r185 deprecated the type `<Canvas shadows>` selects. three falls back on its own; changing it alters shading and needs a compositing browser to judge.                                                       |
| `AV-2: no draw calls recorded after 3 s`                                         | Only in the headless verification pane, which never composites, so nothing drives `requestAnimationFrame`. Driving frames manually records 1,355 draw calls.                                                       |

---

## Software limitations

Genuinely not built yet, as opposed to blocked.

| Item                                          | Notes                                                                                                                                                                                                                                                     |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spawn particles (FR-SPN-1)                    | Materialization is delivered by the shader dissolve, which covers wireframe → fill → solidify. The particle gather and spiral phases are not implemented; the timeline already drives `gather`, `spiral` and `pulse` values that nothing currently reads. |
| Audio (FR-AUD-*)                              | No `AudioEngine`. The boot cue, procedural engine idle, door and selection cues are unimplemented. Everything else is silent-safe.                                                                                                                        |
| Two-hand scale (FR-GST-13)                    | Explicitly future work. The evaluator already receives both hands, so this is one recognizer plus one intent.                                                                                                                                             |
| Pinch-driven manipulation (FR-GST-3/10/11/12) | The pinch recognizer, the modal intent seam and the wheel and door controllers all exist. The grab → drag → release plumbing that connects a pinch to the selected part is not wired.                                                                     |
| Quality-tier effect on the vehicle            | Tiers drive the renderer, post chain and particles. The vehicle's own detail does not respond to tier.                                                                                                                                                    |

---

## Budget status

| Budget                                | Measured                             | Status                                                 |
| ------------------------------------- | ------------------------------------ | ------------------------------------------------------ |
| B-5 main-thread input                 | 0.0066 ms (two hands, end to end)    | ok — 0.33% of the 2.0 ms target                        |
| B-14 per-frame allocation             | 0 objects, asserted by pool identity | ok                                                     |
| B-18 entry chunk                      | 394.2 KiB gzipped                    | **over the 300 KiB target**, under the 450 KiB warning |
| B-9 draw calls                        | **1,355** with the vehicle rendering | **fails** — target 120, failure threshold 200          |
| B-10 triangles                        | 352.8k with the vehicle rendering    | ok — 35% of the 1.0M target                            |
| B-1 / B-2 / B-3 frame and render time | not measured                         | needs a compositing browser                            |

**B-9 is the most serious budget breach — 6.8× its failure threshold.** The cause is the asset,
not the renderer: it arrives as 660 separate meshes across 19 materials, and each is drawn again
for the reflection and shadow passes. No amount of render-side work fixes a 660-mesh scene graph;
the fix is material-based mesh merging at adaptation time, which belongs in `build/adaptVehicle.mjs`
and is measurement work for Milestone 15 rather than something to change mid-audit. Frame time
tracks it directly — p90 sits far above B-1, and the tier auto-demoted to `performance` on its own.

**B-18 is the other standing budget concern.** The floor is structural — Three.js, React,
postprocessing, GLTFLoader and GSAP — and Milestone 15 should decide between raising the target
with evidence or code-splitting the vehicle pipeline behind the spawn gesture.

The vehicle asset itself is 10.76 MB and is **not** Draco- or Meshopt-compressed, and its textures
are PNG/JPEG rather than KTX2. Both are worth revisiting against B-8 and B-11.

---

## Deliberate deviations

Recorded here so they are not mistaken for oversights. Each is argued in full in `ARCHITECTURE.md`
§19 or the relevant folder README.

| Deviation                                         | Reason                                                                                                      |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Fog is exponential, not raymarched                | Raymarching at 1080p is not affordable inside B-2's 8 ms alongside reflection, shadow and four post passes. |
| Bloom is threshold-based, not selective           | Selective bloom needs a second full scene pass — more than the entire B-3 budget.                           |
| Materialization dissolves by `discard`, not alpha | Transparency across 660 meshes means sorting, lost depth writes and multiplied overdraw.                    |
| Draco and Meshopt decoders not wired              | The asset uses neither, and both need decoder binaries vendored to satisfy the no-runtime-CDN rule.         |

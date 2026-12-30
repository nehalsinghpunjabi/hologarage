# Known Limitations

What does not work, why, and what it would take. Separated by cause, because the distinction
matters: an asset limitation is fixed in Blender, a software limitation is fixed in code, and a
hardware limitation is fixed by running the app on a machine with a webcam.

---

## Asset limitations

These are properties of the supplied `2015_koenigsegg_agera_rs.glb`, not of HoloGarage. Every one
of them disables itself through `ContractValidator` and reports the reason in the console and the
developer overlay. **Dropping in a model that provides the missing parts enables the feature with
no code change** — that is what the contract-first loader exists for.

| Feature                        | Status   | Cause                                                                                                                               |
| ------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Steering-wheel animation       | Disabled | Merged into `Interior_Geo_lodA` (32,746 triangles, one mesh).                                                                       |
| Exhaust glow (FR-ENG-2)        | Disabled | Merged into the body carbon meshes.                                                                                                 |
| Staged brake lights (FR-ENG-2) | Partial  | Front and rear lights share one mesh, so headlights and brake lights cannot be lit in sequence. All lights currently rise together. |

If the model is ever re-exported, run `node build/adaptVehicle.mjs` and then `node build/splitPanels.mjs`.
The second needs `build/agera.panels.json` to be made again, because it lists triangles by number.

Where a panel lifts off, small gaps show around the tail lights and vents, which stay on the body.

**What does work on this asset:** body, four independently separated wheels with correct axle
pivots, four brake calipers, opening doors, hood and engine cover, combined lights, materialization, selection, engine, and vehicle
rotation.

---

## Not verified on a live webcam

The machine this was built on blocks camera capture from the test browser. Everything up to that point
has been run for real: photographs of hands were fed through the camera path, and the app recognized an
open palm, spawned the car, tracked the hand, and started the engine on a thumbs-up.

| Item                        | Status                                                                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gesture reliability         | Unmeasured. Six photographs, 60 variations, no errors — but still images, from one source. Definition of Done #3 (ten attempts per gesture) is open |
| **Pinch on a real hand**    | Reported hard to use on a real webcam, then reworked. The rework is tested on synthetic hands only                                                  |
| **Two palms, and fist**     | Two palms: synthetic hands only. Fist: no errors on the photographs, not tried live                                                                 |
| Camera grant and disconnect | Denial and retry are exercised. Unplugging a camera mid-session is not                                                                              |

---

## Waived requirements

Specified, not built, and not needed by the current version. [ROADMAP.md](ROADMAP.md) says where
each would go.

| Requirement                                                                           | State                                                                                                                                          |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Sound (FR-AUD-*)                                                                      | Spawn, engine and mute only; no door or selection cues. Sound needs one click or key press first, because browsers do not count a hand gesture |
| Selecting and dragging individual parts (FR-SEL-*, FR-GST-3/10/11)                    | Selection and wheels have controllers, both dormant. Panels open together, not one by one. A pinch always holds the whole car                  |
| Two-hand scaling (FR-GST-13)                                                          | Not started                                                                                                                                    |
| One Euro landmark filtering (FR-REC-8)                                                | `OneEuroFilter` exists and is tested, but nothing uses it. Interpolation and damping do the smoothing                                          |
| Garage, floor, fog, reflections, depth of field, camera drift (FR-CAM-*, NFR-VIS-2/4) | Superseded by the camera-first design. The scene modules remain, unmounted                                                                     |
| No full-screen webcam background (FR-TRK-6)                                           | Reversed: the webcam _is_ the background                                                                                                       |

---

## Performance waivers

Measured on an Intel Iris Xe laptop (i5-1135G7), 1920×1080. Details in
[OPTIMIZATION.md](OPTIMIZATION.md).

| Budget              | Target  | Measured                                                    | Why it is accepted                                                                                                                                    |
| ------------------- | ------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| B-1 frame time, p90 | 16.6 ms | ~19 ms scripted; 26–30 ms with MediaPipe running            | Median holds 60 FPS. MediaPipe and the renderer share one integrated GPU, so some frames wait for it. A discrete GPU, or a smaller window, removes it |
| B-2 GPU time        | 8 ms    | ~9 ms                                                       | Inside the 9.5 ms warning line, on hardware below the reference                                                                                       |
| B-3 post-processing | 4 ms    | Not isolated; bloom was ~8 ms of 21 ms before the pixel cap | Bloom is the hologram look                                                                                                                            |
| B-18 entry bundle   | 300 KiB | 370 KiB gzipped                                             | Under the 450 KiB warning. Three.js is most of it, and everything in it is needed for the first frame                                                 |
| B-11 texture memory | —       | 8.8 MB estimated                                            | Far under budget; not measured from the GPU                                                                                                           |

---

## Benign runtime warnings

| Warning                                                                         | Source                                                                                                                          |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `Using NORM_RECT without IMAGE_DIMENSIONS is only supported for the square ROI` | MediaPipe, once per start, on non-square video. The Tasks API has no way to supply it                                           |
| `THREE.Clock: This module has been deprecated`                                  | A dependency                                                                                                                    |
| `A VideoFrame was garbage collected without being closed`                       | Seen once in some development sessions, cause not found. Every frame the worker receives is closed, and tracking does not stall |
| `AV-2: no draw calls recorded after 3 s`                                        | Development only, when the tab is hidden and the browser stops drawing                                                          |

---

## Deliberate deviations

| Deviation                                                         | Reason                                                                                                   |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Bloom is threshold-based, not selective                           | Selective bloom needs a second full scene pass                                                           |
| Materialization dissolves by `discard`, not alpha                 | Transparency would mean sorting, lost depth writes and overdraw                                          |
| Glass is tinted, not refractive                                   | Refraction made three.js draw the whole car twice, and could not have shown the webcam through it anyway |
| Missing parts are reported in diagnostics, not the HUD (FR-AST-7) | No active gesture uses them, and the notice sat on top of the user                                       |
| Draco and Meshopt decoders not wired                              | The model uses neither, and both need decoders vendored to satisfy the no-runtime-CDN rule               |

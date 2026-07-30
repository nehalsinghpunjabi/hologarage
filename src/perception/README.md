# `perception/`

Webcam lifecycle, hand inference, filtering, and the metric palm frame.

|                 |                                                        |
| --------------- | ------------------------------------------------------ |
| **May import**  | `types/`, `config/`, `utils/`, `state/`                |
| **Imported by** | `gestures/`, `intent/`, `systems/`, `hooks/`, `scene/` |

**Status:** implemented in Milestone 6. Empty until then.

## Belongs here

`CameraService`, the `HandTrackingSource` interface and its two implementations, the tracking
worker, One Euro filtering, `SampleBuffer`, `TemporalReconstructor`, `PalmFrameBuilder`.

## Does not belong here

Any notion of a gesture, a vehicle, or a scene. This layer emits `HandFrame` and knows nothing
about what consumes it.

## Why it is separate from `gestures/`

This code is I/O-heavy and impure — cameras, WASM, workers, permissions. `gestures/` is the
exact opposite: pure functions testable against recorded fixtures with no camera and no GPU
(FR-REC-3). Merging them would force every recognizer test to mock MediaPipe.

## Key outputs

- `HandFrame` — smoothed, temporally reconstructed, metric. Pre-allocated and mutated in place;
  one instance per hand for the process lifetime.
- Palm span (index MCP → pinky MCP, in metres) — the project's scale reference, and the
  normalizer that makes every recognizer scale-invariant (FR-SPC-4, FR-REC-5).

Filtering runs at **sample rate inside the worker**, not at render rate: filtering 60 times a
second over 30 Hz data would process duplicate samples and distort the filter's velocity
estimate.

# `perception/`

Webcam lifecycle, hand inference, filtering, and the metric palm frame.

|                 |                                                        |
| --------------- | ------------------------------------------------------ |
| **May import**  | `types/`, `config/`, `utils/`, `state/`                |
| **Imported by** | `gestures/`, `intent/`, `systems/`, `hooks/`, `scene/` |

## Belongs here

`CameraService`, the `HandTrackingSource` interface and its two implementations, the tracking
worker, `SampleBuffer`, `PalmFrameBuilder`. `OneEuroFilter` is here too, tested but unused.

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

`SampleBuffer` interpolates between the last two samples, so 60 Hz consumers see smooth motion from 30 Hz
data. It also expires hands: no sample for 200 ms means the hand is gone. Presence that nothing clears
turns one misread frame into a permanent ghost.

## Crossing the worker boundary

Two bugs in this folder came from getting this wrong, so the rules are written down.

**Only put genuinely transferable objects in a transfer list.** The list is not "things to send" —
it is "things to move", and the browser rejects anything else with
`DataCloneError: Value at index N does not have a transferable type`. Verified against this
project's target browser:

| Object                       | Transferable | Notes                                                         |
| ---------------------------- | ------------ | ------------------------------------------------------------- |
| `ArrayBuffer`                | ✅           | The landmark and world buffers.                               |
| `ReadableStream`             | ✅           | How camera frames reach the worker.                           |
| `VideoFrame`                 | ✅           | Travels inside the stream; never posted directly.             |
| `MessagePort`, `ImageBitmap` | ✅           | Unused here.                                                  |
| **`MediaStreamTrack`**       | ❌           | **Not transferable.** Cannot be cloned either.                |
| **A typed-array view**       | ❌           | Transfer `view.buffer`, never `view` — the view is a wrapper. |

**A `MediaStreamTrack` cannot reach a worker.** Transferable tracks are flagged/origin-trial only,
so there is no message shape that moves one. Construct the `MediaStreamTrackProcessor` on the
**main thread** and transfer its `readable` instead. Inference still runs entirely in the worker;
only the plumbing moved.

**Probe capabilities, do not assume them.** `WorkerTrackingSource` checks
`MediaStreamTrackProcessor` and transferable-stream support before spawning anything, using
`structuredClone(stream, { transfer: [stream] })` — the same serialization `postMessage` performs.
A browser that cannot do it falls back at capability detection, honestly, rather than throwing
from `bind` after the camera is already open.

**Never start a worker loop with a bare `void loop()`.** A throw inside it becomes an unhandled
rejection: the stream stops, no sample ever arrives, and the source looks like it initialized fine
and then went quiet — indistinguishable from the user leaving the frame. `loop` wraps `pump` and
posts the reason for every exit, including a clean end of stream.

**The start-up timeout includes the download.** About 9 MB on a first visit, instant on localhost. A
worker that fails to start must be disposed before falling back, or it keeps competing with its replacement.

**MediaPipe requires strictly increasing timestamps.** `nextTimestamp` guarantees them.

**A worker has its own clock.** `performance.now()` counts from when the worker was created, so samples are
sent as `performance.timeOrigin + performance.now()` and converted back on arrival. Compared raw, every
sample looked many seconds old and interpolation silently never ran.

**The `recycle` protocol has two halves.** The main thread transfers the sample's buffers back
after copying out of them (`SampleBuffer.push` copies, so detaching afterwards is safe); the worker
must handle `recycle` and reuse them. For a long time only the main-thread half existed, so the
worker allocated two `Float32Array`s per frame forever and the message was silently ignored.
Recycled buffers are zeroed before reuse.

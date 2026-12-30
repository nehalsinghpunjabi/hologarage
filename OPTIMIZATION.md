# Optimization

What was slow, what was done, and what was considered and left alone. Measured on an Intel Iris Xe
laptop (i5-1135G7) — integrated graphics, which is the case worth optimizing for.

Final numbers are from the 10-minute session archived in [perf-report.json](perf-report.json).

## Result

| Budget                      | Before       | After                   | Target / failure |
| --------------------------- | ------------ | ----------------------- | ---------------- |
| B-1 frame rate              | 10 FPS       | **60 FPS**              | 60               |
| B-1 frame time, p90         | ~990 ms      | **18.5 ms**             | 16.6 / 22        |
| B-9 draw calls              | 1,344        | **36–40**               | 120 / 200        |
| B-10 triangles drawn        | 352,800      | **177,800**             | 1,000,000        |
| B-2 GPU time                | 13.9 ms      | **9.4 ms**              | 8 / 12           |
| B-15 long tasks             | not recorded | **0 in 10 minutes**     | 0                |
| B-13 heap growth            | not recorded | **−0.08 MB/min** (flat) | none             |
| B-14 intent objects created | 40           | **40**, start to end    | no growth        |
| B-18 entry bundle, gzipped  | 394 KiB      | **370 KiB**             | 300 / 700        |

"Before" was measured in a small 776×954 canvas on a development build, and includes start-up stalls in
its p90. "After" is an optimized build at **1920×1080**, so the comparison understates the gain.

With MediaPipe running as well, on the same GPU at 1080p: 56–60 FPS, p90 26–30 ms. That is the remaining
breach; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md#performance-waivers).

## What was done

### Refraction was drawing the car twice

The two window panes use physical _transmission_. When any visible material does, three.js first renders
every opaque object into a texture, so the glass has something to bend. That was all 660 meshes, again,
for two panes — and what is behind the glass here is a webcam that is not in the scene at all.

Turning it off halved both draw calls and triangles. Removing the garage, shadows and reflections
beforehand had saved 11 draw calls out of 1,355: they were blamed for the second pass and were not it.

### 660 meshes became about 30

Draw calls are paid per mesh, and most of these were fragments of a few triangles. `mergeByMaterial.ts`
joins meshes that share a material and belong to the same part. Wheels stay separate, so they still turn.

### Pixels were capped, not just pixel ratio

With 36 draw calls, a full-HD window still took 21 ms of GPU time. Switching parts off, one at a time:

| Configuration at 1920×1080 | GPU time    |
| -------------------------- | ----------- |
| Bloom and 4× antialiasing  | 21.1 ms     |
| Without antialiasing       | 17.6 ms     |
| Without bloom              | 12.9 ms     |
| Without either             | 9.6 ms      |
| **Both, at 1280×720**      | **~9.1 ms** |

All of it scales with pixels, and the canvas is mostly empty ones. The webcam picture is 720p, so on the
lowest quality tier the 3D layer now is too. That bought more than removing either effect, and kept both.

### Two effects were removed

Depth of field and vignette cannot reach the webcam picture, which is a separate element. All they could
do was blur and darken the car.

## Considered and left alone

| Idea                               | Why not                                                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| Drop bloom on the lowest tier      | It is the hologram look, and the pixel cap made it affordable                                      |
| Run inference less often           | Would shorten the slowest frames at the cost of visible lag in the hand                            |
| Merge in the offline adapter       | Only helps models that go through it (ADR-18)                                                      |
| Split the bundle                   | Everything in it is needed for the first frame; splitting would trade one request for two          |
| Compress the model (Meshopt, KTX2) | Worth doing for download size (10.8 MB); does nothing for frame rate. On the [roadmap](ROADMAP.md) |
| Simplify the geometry              | Triangles are at 18% of budget                                                                     |

## Measuring it yourself

```powershell
npm run perf
```

```powershell
npm run preview
```

Then open `http://localhost:4173/?gate`. A scripted hand spawns the car, moves it, starts the engine, turns
it by pinching, and disappears; after 60 seconds the report is in the console and on
`window.__gateReport`, including whether each step worked. `?gate=600` runs for ten minutes. Keep the tab
visible: browsers slow hidden tabs down.

Read p90 with care. On a 60 Hz screen a perfect frame is 16.7 ms, so 17–19 ms is timer jitter, not work.

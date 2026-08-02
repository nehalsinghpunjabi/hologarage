# Gesture System

The vocabulary, how recognition works, and how to add a gesture.

Full rationale lives in `ARCHITECTURE.md` §8; this document is the operational reference.

---

## Vocabulary

| Gesture        | Kind        | Definition                                                           | Requirement |
| -------------- | ----------- | -------------------------------------------------------------------- | ----------- |
| `openPalm`     | discrete    | All five digits extended, fingers spread, palm flat-on to the camera | FR-GST-1    |
| `pinch`        | continuous  | Thumb and index tips close **with the index extended**               | FR-GST-2    |
| `fist`         | discrete    | Every finger curled **and the thumb folded**                         | FR-GST-5    |
| `peace`        | discrete    | Index and middle extended and separated; ring and pinky curled       | FR-GST-6    |
| `threeFingers` | discrete    | Index, middle and ring extended; pinky curled                        | FR-GST-7    |
| `thumbsUp`     | discrete    | Fingers curled, thumb extended and pointing against image gravity    | FR-GST-8    |
| `point`        | continuous  | Index extended; middle, ring and pinky curled; thumb unconstrained   | FR-GST-9    |
| `wristRoll`    | **channel** | Signed roll angle of the palm frame, in radians                      | FR-GST-4    |

### Kinds

- **discrete** — edge-triggered. Fires **once** on entry and cannot fire again until released and
  re-performed (FR-REC-7).
- **continuous** — level-driven. Publishes a value every frame while held.
- **channel** — measured every frame but **never competes for the active slot**. Wrist roll is
  orthogonal to hand shape: you can roll your wrist while making any pose, and its confidence
  expresses how _measurable_ the angle is, which is near 1 for any hand facing the camera.
  Treating it as a competitor meant it tied with or beat every pose recognizer and, being
  level-driven, suppressed all discrete firing.

## How recognition works

Each recognizer is a **pure function** of one `HandFrame` that writes into a caller-supplied
score. It holds no state, knows nothing of time, and knows nothing of the vehicle — which is what
makes the whole vocabulary testable against fixtures with no camera, no GPU and no scene.

Every distance is measured on **world landmarks** (metres) and divided by **palm span** (index MCP
to pinky MCP), so a threshold means the same thing whether the user's hand is near the camera or
far from it, large or small (FR-REC-5).

Measurements are mapped onto `[0,1]` by a linear ramp between two configured thresholds, so a
confidence of 0.9 means the same thing in every recognizer and arbitration between them is
meaningful rather than accidental.

Image-space landmarks are used in exactly **one** place: thumb verticality, because "up" belongs
to the camera frame, not the hand. That computation normalizes by its own vector length so it
stays unitless — mixing image coordinates with metric palm spans produces a number that only
appears to work.

## Confusion pairs (FR-REC-9)

`fist`/`thumbsUp` and `peace`/`threeFingers` differ by a single digit. Each pair is mutually
exclusive **by construction**, not by arbitration: every recognizer takes the `min` of its
required terms, and each pair disagrees on at least one term.

- `fist` requires a **folded thumb**; `thumbsUp` requires an **extended** one.
- `peace` requires a **curled ring finger**; `threeFingers` requires an **extended** one.

The loser therefore collapses toward zero rather than trailing narrowly, which matters because
arbitration between near-equal scores is decided by noise.

Conjunctions use `min`, never a mean. A mean lets one strongly-extended finger be outvoted by the
others: with an averaged fist score, a pointing hand had three of four fingers curled, averaged
0.75, cleared the fist threshold, and fired alongside `point`.

## Arbitration and temporal gating

All temporal logic lives in `GestureEvaluator`, never in a recognizer (ADR-6).

1. **Score** every recognizer, then smooth its confidence exponentially (`alpha 0.35`), seeded on
   the first frame so a first recognition is not delayed by the filter's time constant.
2. **Arbitrate** — the highest score above its own detection threshold wins. Channels are skipped.
3. **Hysteresis** — the active gesture keeps winning while it stays above its **own** release
   threshold, even if a rival scores marginally higher. A challenger displaces it only by scoring
   strictly higher.
4. **Tie-break** — exact ties resolve by `GESTURE_PRIORITY`, which is policy in config, never
   registration order.
5. **Hold** — a discrete gesture must remain the winner for its `holdMs` before firing.
6. **Cooldown** — **per gesture**. A shared timestamp let one gesture's cooldown delay a different
   one; after an open palm, a peace sign was swallowed for up to 1.5 s.
7. **Edge trigger** — after firing, the gesture is disarmed until it stops winning and returns.

One evaluator per hand. Sharing one across both would apply one hand's hold timer and cooldowns to
the other's gestures.

## Tuning

Every threshold is data in `config/gesture.config.ts`. No recognizer contains a numeric literal.

| Group               | Controls                                                          |
| ------------------- | ----------------------------------------------------------------- |
| `GESTURE_PARAMS`    | Per-gesture detection, release, hold and cooldown                 |
| `GESTURE_GEOMETRY`  | Finger and thumb extension bands, pinch distances, spread, facing |
| `GESTURE_PRIORITY`  | Deterministic tie-break order                                     |
| `GESTURE_SMOOTHING` | Confidence smoothing alpha                                        |

## Adding a gesture (FR-GST-14)

Exactly three files change:

1. A new recognizer function in `gestures/recognizers.ts`.
2. One entry in `gestures/GestureRegistry.ts`.
3. One `GESTURE_PARAMS` block in `config/gesture.config.ts` (plus any new geometry constants).

No scene, render, vehicle or UI code is touched. Adding a gesture to the `GestureId` union is the
only type change; the evaluator, intent resolver and overlay pick it up automatically. If a change
requires more than this, the seam has been broken.

Add fixtures alongside it: a canonical positive pose, negatives against every existing gesture, a
borderline case, and — if it neighbours an existing gesture — an explicit confusion-pair test.

## Fixtures and testing

Fixtures are **generated from semantic pose parameters** (per-finger extension, spread, thumb
angle, palm facing, roll, handedness), not hard-coded landmark arrays. A test reads as the gesture
it means, and a borderline case is written as `{ index: 0.72 }` rather than a magic coordinate.

The builder is calibrated against the same config the recognizers read, and `fixtures.test.ts`
asserts that round trip. Without it, fixtures would silently encode arithmetic errors and every
test built on them would be green while measuring the wrong thing.

Coverage: positive, negative, borderline, left/right, scale-invariance, noisy landmarks, partial
occlusion, gesture transitions and rapid motion.

## Assumptions and limitations

Fixtures are geometrically plausible, not recorded. They exercise recognizer **logic** —
thresholds, discrimination, invariance, noise tolerance — deterministically and without hardware.

They cannot substitute for real hands. **Threshold tuning against recorded MediaPipe landmarks
remains outstanding**, along with webcam lighting, motion blur and genuine occlusion. Two specific
items need hardware confirmation:

- The sign convention of MediaPipe's world-landmark z axis. `openPalm` currently tests
  `|normal.z|`, which accepts the back of the hand as well as the palm; a signed test would be
  tighter but guessing the sign would make the gesture fail silently on real input.
- Thumb verticality is measured in normalized image space, whose axes are scaled by frame width
  and height independently. The anisotropy is small at 16:9 but should be confirmed.

# Gesture System

The vocabulary, how recognition works, and how to add a gesture.

Full rationale lives in `ARCHITECTURE.md` §8; this document is the operational reference.

---

## Vocabulary

**Active** — what the app listens for (`ACTIVE_GESTURES` in `config/gesture.config.ts`):

| Gesture     | Kind        | Does                                             | Definition                                                                                                             |
| ----------- | ----------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `openPalm`  | discrete    | Summons the car                                  | Four fingers extended on average, none curled. Thumb and palm direction do not matter                                  |
| `pinch`     | continuous  | Holds the car while it lasts                     | Thumb and index tips close, **index tip clear of its own knuckle**. A bent finger is fine                              |
| `twoPalms`  | discrete    | Opens or closes the doors, hood and engine cover | Both hands an open palm at once. Not a recognizer, which sees one hand: `TwoPalms` reads both hands' `openPalm` scores |
| `fist`      | discrete    | Puts the car away                                | Every finger curled, thumb tip tucked by the index knuckle, held for half a second                                     |
| `thumbsUp`  | discrete    | Starts the engine                                | Fingers curled, thumb tip clear of the index knuckle, thumb pointing up in the picture                                 |
| `wristRoll` | **channel** | Turns the car during a pinch                     | Signed angle of the knuckle line, in radians                                                                           |

**Dormant** — implemented and tested, never scored. They would open single doors, or select parts, which this version does not do, and every active gesture is one more thing to misread:

| Gesture        | Kind       | Definition                                                         |
| -------------- | ---------- | ------------------------------------------------------------------ |
| `peace`        | discrete   | Index and middle extended and separated; ring and pinky curled     |
| `threeFingers` | discrete   | Index, middle and ring extended; pinky curled                      |
| `point`        | continuous | Index extended; middle, ring and pinky curled; thumb unconstrained |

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

Every distance is measured on **world landmarks** (metres) and divided by the hand's own size, so a
threshold means the same thing near the camera or far from it, for a large hand or a small one
(FR-REC-5). That size is the palm width (index MCP to pinky MCP), or 0.72 × palm length if greater:
MediaPipe's palm width collapses to a third when a hand turns side-on, and dividing by it inflated
every ratio.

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

- `fist` requires the thumb tip **tucked by the index knuckle**; `thumbsUp` requires it **clear**.
- `peace` requires a **curled ring finger**; `threeFingers` requires an **extended** one.

The loser therefore collapses toward zero rather than trailing narrowly, which matters because
arbitration between near-equal scores is decided by noise.

Conjunctions use `min`, not a mean: averaged, a pointing hand had three of four fingers curled,
scored 0.75 and fired as a fist. `openPalm` is the exception. It has no neighbour one finger away, and
as a `min` of seven terms it failed whenever any one was imperfect — so it averages the four fingers
and separately requires that none is curled.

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

| Group               | Controls                                                        |
| ------------------- | --------------------------------------------------------------- |
| `GESTURE_PARAMS`    | Per-gesture detection, release, hold and cooldown               |
| `GESTURE_GEOMETRY`  | Finger and thumb bands, pinch distances, spread                 |
| `GESTURE_PRIORITY`  | Deterministic tie-break order                                   |
| `GESTURE_SMOOTHING` | Confidence smoothing alpha                                      |
| `GRAB_CONFIG`       | When a pinch takes and drops the car, how far a wrist turn goes |

To tune against your own hand: `npm run dev`, open **Diagnostics** (top right), and read the live
confidence of each gesture while you hold the pose.

| Symptom                               | Look at                                                                                       |
| ------------------------------------- | --------------------------------------------------------------------------------------------- |
| Pose held, confidence just short      | That gesture's `detectionThreshold` in `GESTURE_PARAMS`                                       |
| Pose held, confidence near 0          | A definition does not fit your hand: `GESTURE_GEOMETRY`. Lowering the threshold will not help |
| Confidence fine, but it does not fire | `holdMs`, or another gesture is winning                                                       |
| The car drops out of a pinch          | Lower `GRAB_CONFIG.release`, or raise `letGoMs`                                               |
| `Hands` flickers between 0 and 1      | Light and distance, not thresholds                                                            |

While the car is held, every other gesture is ignored: a hand closing into a pinch or opening out of one
passes close to a fist and an open palm.

## Adding a gesture (FR-GST-14)

1. Add its name to `GestureId` in `types/gesture.ts`. The compiler then points at everything below.
2. Write the recognizer in `gestures/recognizers.ts`.
3. Register it in `gestures/GestureRegistry.ts`.
4. In `config/gesture.config.ts`: a `GESTURE_PARAMS` block, a place in `GESTURE_PRIORITY`, any new
   geometry constants, and its name in `ACTIVE_GESTURES`.
5. Say what it means: a case in `intent/IntentResolver.ts`.
6. Give it a line in `ui/GestureCheatSheet.tsx`, or nobody will know it exists.

The evaluator, the diagnostics overlay and the systems need no change. If the new gesture needs a new
_behaviour_, that is a new intent and a handler in `systems/IntentDispatcher.ts`.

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

### Photographed hands

`recordedHands.test.ts` runs the active gestures on landmarks MediaPipe produced from photographs of
real hands: a thumbs-up, fist, victory sign, pointing finger and two open hands, each rotated up to
±30°, mirrored, shrunk, and blurred in the dark — 60 in all. Every open palm and thumbs-up is
recognized, and nothing fires on a hand showing something else.

They earned their place. Synthetic fixtures had all passed while a fist came within 0.1 of starting
the engine and flat, well-lit open palms were being rejected.

## What is still unknown

- **No reliability figure exists.** Six photographs are a sanity check. Moving hands, motion blur and
  bad light on a live webcam are untested.
- **`pinch` has only synthetic fixtures.** None of the photographs shows one. If a gesture needs tuning
  first, it is likely this one.
- Thumb direction is measured in normalized image space, whose axes scale separately, so at 16:9 a
  leaning thumb reads as slightly more upright than it is.

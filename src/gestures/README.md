# `gestures/`

Recognizers, the registry, and the evaluator.

|                 |                                                        |
| --------------- | ------------------------------------------------------ |
| **May import**  | `types/`, `config/`, `utils/`, `state/`, `perception/` |
| **Imported by** | `intent/`, `systems/`, `hooks/`, `scene/`              |

**Status:** implemented in Milestone 7. Empty until then.

## The recognizer contract

A recognizer is a **pure function** of a `HandFrame` that writes into a caller-supplied score
struct. It holds no state, knows nothing of time, and knows nothing of the vehicle (FR-REC-3).

That purity is what makes recognizers testable against recorded landmark fixtures with no
camera, no GPU and no scene — and it is why all temporal logic (hold windows, hysteresis,
cooldowns) lives in the evaluator instead (ADR-6). Solving those per recognizer would mean eight
copies to tune and eight opportunities to get it wrong.

## Scale invariance

Every distance a recognizer computes is divided by palm span. A pinch is "thumb-to-index below
0.35 palm spans", never "below 40 pixels" — which is what keeps recognition stable as the user
moves toward or away from the camera (FR-REC-5).

## Adding a gesture (FR-GST-14)

Exactly three files change:

1. a new recognizer module here,
2. one entry in the registry,
3. one params block in `config/gesture.config.ts`.

No scene, render, or interaction code is touched. If a change requires more than this, the seam
has been broken.

## Does not belong here

What a gesture _means_. The pinch recognizer reports a distance; `intent/` decides whether that
spins a wheel or opens a door (FR-GST-15).

# `intent/`

The seam between recognition and behaviour.

|                 |                                                                     |
| --------------- | ------------------------------------------------------------------- |
| **May import**  | `types/`, `config/`, `utils/`, `state/`, `perception/`, `gestures/` |
| **Imported by** | `systems/`, `hooks/`, `scene/`                                      |

**Status:** implemented in Milestone 7. The `Intent` union already exists in
`types/intent.ts`; the resolver and queue land here.

## Why this layer exists

Gesture recognition must not know that doors exist, and the vehicle must not know that MediaPipe
exists. Between them sits a small vocabulary of commands produced by resolving _gesture +
selection + vehicle state_ together.

The pinch recognizer reports "thumb and index are 0.31 palm-spans apart, strength 0.82". The
resolver — which knows a wheel is selected — turns that into `SPIN_WHEEL`. **Neither layer grows
when the other does.**

This is what makes pinch modal (FR-GST-15) and gesture addition cheap (FR-GST-14) achievable
rather than aspirational.

## Belongs here

`IntentResolver`, the pooled `IntentQueue`.

## Does not belong here

Execution. Intents are drained by `systems/` in the fixed order of ARCHITECTURE §6.2, which is
what makes command effects deterministic and the interaction layer replayable from a recorded
intent log.

## Extension point

Voice commands, WebXR input and any future modality emit the **same** intents. Because this is
the seam, none of them requires a change to `gestures/` or `systems/`.

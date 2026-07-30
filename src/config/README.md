# `config/`

Every tunable constant in the application.

|                 |            |
| --------------- | ---------- |
| **May import**  | `types/`   |
| **Imported by** | everything |

## Belongs here

Gesture thresholds, hold windows, hysteresis values, camera constraints, spatial offsets,
quality-tier settings, performance budgets, feature flags.

## Does not belong here

Logic. These modules export data; anything that computes belongs in `utils/` or the layer that
owns the behaviour.

## Why one location

Spec §10.2 requires every recognizer threshold to be configuration rather than a literal, so
Milestone 7's tuning pass is an exercise in editing one file instead of hunting through eight
recognizers. The rule generalizes: **no numeric literal for a tunable exists outside this
folder.**

`performance.config.ts` is additionally dependency-free, because the build-time bundle-budget
plugin imports it under a Node tsconfig with no DOM lib. Adding an import there would couple
the build to the application.

## Universal leaf

Like `types/`, `config/` imports nothing that could import it back, so every layer may read it
directly. Threading constants through constructor parameters purely to satisfy a lint rule
would be ceremony with no benefit.

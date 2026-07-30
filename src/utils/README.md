# `utils/`

Pure, dependency-free helpers.

|                 |                     |
| --------------- | ------------------- |
| **May import**  | `types/`, `config/` |
| **Imported by** | every layer above   |

## Contents

| Module            | Purpose                                                                     |
| ----------------- | --------------------------------------------------------------------------- |
| `perf.ts`         | Frame instrumentation — ring buffers, percentiles, per-stage brackets (B-1) |
| `disposal.ts`     | LIFO `DisposalRegistry` with nested scopes                                  |
| `pool.ts`         | `ObjectPool` for zero-allocation hot paths (NFR-PRF-2)                      |
| `vec3.ts`         | Out-parameter vector maths                                                  |
| `capabilities.ts` | Platform feature detection (NFR-PLT-2/3/4/5)                                |

## Rules

Everything here is unit-tested and runs in the Node test environment — no DOM, no GPU, no
camera. `capabilities.ts` is the sole exception, since detecting browser features is precisely
its job.

Vector maths uses **out parameters**: every operation writes into a caller-supplied object and
returns it. Nothing allocates. This is what lets `perception/` derive a palm frame — several
cross products and normalizations per hand per frame — without producing garbage.

`vec3.ts` deliberately does not use Three.js types. Three's `Vector3` satisfies `Vec3Like`
structurally, so scene code passes its own objects straight in, while recognizer maths stays
testable without a renderer.

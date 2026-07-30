# `assets/`

Bundled static files processed by Vite — hashed and cache-busted at build time.

|                 |                              |
| --------------- | ---------------------------- |
| **May import**  | nothing (no code lives here) |
| **Imported by** | any layer, by path           |

**Status:** empty. Populated as later milestones need it.

## Belongs here

Small static resources imported by module path: icons, fonts, any bundled audio.

## Does not belong here

**Large binaries.** The vendored MediaPipe runtime (`hand_landmarker.task` and the WASM files)
and the vehicle GLTF go in `public/`, not here — they are fetched at runtime rather than
imported, and routing multi-megabyte binaries through the bundler would defeat code splitting
and inflate the entry chunk (B-18).

## Audio

There are no engine or boot audio assets, by design. Engine idle is **procedurally synthesized**
with Web Audio (FR-AUD-3) — a real implementation, not a stand-in — which removes the dependency
on an unlicensed engine recording. Sample-based playback remains supported if audio files are
supplied later.

## Environment lighting

Likewise there is no `.hdr` file. The environment is lit by an in-engine studio rig of area
lightformers baked to a cubemap (FR-AST-8): a complete implementation with no external asset,
no CDN fetch, and direct authored control over the blue key light that a generic HDRI would not
provide.

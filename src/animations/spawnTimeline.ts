import gsap from 'gsap';
import type { Milliseconds, Normalized } from '../types/units';

/**
 * The materialization timeline (FR-SPN-1, ADR-8).
 *
 * The spawn is six phases with distinct easings over precise windows — exactly what a timeline
 * expresses well and what hand-rolled easing code expresses badly.
 *
 * ## Created paused, advanced by the orchestrator
 *
 * GSAP drives its own `requestAnimationFrame` ticker. Left alone, HoloGarage would have two
 * independent RAF loops racing, with tween updates landing at unpredictable points relative to
 * the render — the spawn effect and the frame it belongs to would tear apart. The timeline is
 * therefore created paused and its playhead is set explicitly from the frame loop, so there is
 * exactly one clock.
 *
 * That also makes the sequence scrubbable for debugging and trivially interruption-safe
 * (FR-SPN-3): it advances only on our terms.
 *
 * GSAP writes to a plain object. It never touches the scene graph.
 */

/** Phase windows from spec §7.4, in milliseconds. */
export const SPAWN_PHASES = {
  gather: [0, 250],
  spiral: [250, 450],
  wireframe: [450, 700],
  fill: [700, 900],
  solidify: [900, 1000],
} as const;

export const SPAWN_DURATION_MS: Milliseconds = 1000;

/**
 * The values the timeline drives. Read by `SpawnSystem`, which copies them into shader uniforms.
 *
 * Kept as one mutable object so the timeline allocates nothing per frame.
 */
export interface SpawnProgress {
  /** Particles converging from dispersed cloud to vehicle surface. */
  gather: Normalized;
  /** Spiral tightening, layered on top of gather. */
  spiral: Normalized;
  /** Edge geometry resolving bottom-to-top. */
  wireframe: Normalized;
  /** Surfaces filling in from wireframe to translucent. */
  fill: Normalized;
  /** Final opacity and the energy pulse. */
  solidify: Normalized;
  /** Convenience: overall 0 → 1 used as the material dissolve threshold. */
  materialize: Normalized;
  /** Expanding pulse radius, 0 until solidify begins. */
  pulse: Normalized;
}

export function createSpawnProgress(): SpawnProgress {
  return { gather: 0, spiral: 0, wireframe: 0, fill: 0, solidify: 0, materialize: 0, pulse: 0 };
}

export interface SpawnTimeline {
  /** Sets the playhead. `atMs` is clamped to the sequence length. */
  seek(atMs: Milliseconds): void;
  readonly progress: SpawnProgress;
  readonly durationMs: Milliseconds;
  reset(): void;
  dispose(): void;
}

const ms = (value: number): number => value / 1000;

export function createSpawnTimeline(progress = createSpawnProgress()): SpawnTimeline {
  const timeline = gsap.timeline({ paused: true });

  /* Particles rush inward, decelerating as they arrive — `power2.out` reads as arrival rather
     than as a constant slide. */
  timeline.to(
    progress,
    {
      gather: 1,
      duration: ms(SPAWN_PHASES.gather[1] - SPAWN_PHASES.gather[0]),
      ease: 'power2.out',
    },
    ms(SPAWN_PHASES.gather[0]),
  );

  /* The spiral tightens: slow to start, fast at the end, so the collapse feels deliberate. */
  timeline.to(
    progress,
    { spiral: 1, duration: ms(SPAWN_PHASES.spiral[1] - SPAWN_PHASES.spiral[0]), ease: 'power3.in' },
    ms(SPAWN_PHASES.spiral[0]),
  );

  /* Wireframe sweeps bottom-to-top at a near-constant rate; easing here would read as a stutter. */
  timeline.to(
    progress,
    {
      wireframe: 1,
      duration: ms(SPAWN_PHASES.wireframe[1] - SPAWN_PHASES.wireframe[0]),
      ease: 'none',
    },
    ms(SPAWN_PHASES.wireframe[0]),
  );

  timeline.to(
    progress,
    { fill: 1, duration: ms(SPAWN_PHASES.fill[1] - SPAWN_PHASES.fill[0]), ease: 'power1.inOut' },
    ms(SPAWN_PHASES.fill[0]),
  );

  timeline.to(
    progress,
    {
      solidify: 1,
      duration: ms(SPAWN_PHASES.solidify[1] - SPAWN_PHASES.solidify[0]),
      ease: 'power2.out',
    },
    ms(SPAWN_PHASES.solidify[0]),
  );

  /* The pulse expands past the body and fades — it starts with solidify but outlives it. */
  timeline.to(
    progress,
    { pulse: 1, duration: ms(420), ease: 'power2.out' },
    ms(SPAWN_PHASES.solidify[0]),
  );

  /* The surface starts rising once the particles have formed the silhouette it rises through. */
  timeline.to(
    progress,
    {
      materialize: 1,
      duration: ms(SPAWN_DURATION_MS - SPAWN_PHASES.wireframe[0]),
      ease: 'none',
    },
    ms(SPAWN_PHASES.wireframe[0]),
  );

  return {
    progress,
    durationMs: SPAWN_DURATION_MS,
    seek(atMs) {
      const clamped =
        atMs < 0 ? 0 : atMs > SPAWN_DURATION_MS + 420 ? SPAWN_DURATION_MS + 420 : atMs;
      timeline.time(clamped / 1000, true);
    },
    reset() {
      timeline.time(0, true);
      progress.gather = 0;
      progress.spiral = 0;
      progress.wireframe = 0;
      progress.fill = 0;
      progress.solidify = 0;
      progress.materialize = 0;
      progress.pulse = 0;
    },
    dispose() {
      timeline.kill();
    },
  };
}

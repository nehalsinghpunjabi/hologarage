import type { FrameSystem } from '../types/system';
import type { Seconds } from '../types/units';

/** The shape of a Three.js uniform, without importing Three into this module. */
export interface TimeUniform {
  value: number;
}

/**
 * Drives every time-based environment uniform from the single frame clock.
 *
 * GPU-animated effects need elapsed time. Letting each one call `useFrame` would scatter the
 * ordering contract ADR-4 exists to centralize, and — worse — would let different effects
 * observe slightly different times within a frame, so a particle field and the fog it drifts
 * through could disagree about *when* they are.
 *
 * One clock, one write per uniform per frame, and anything time-driven registers with it:
 * ambient motes now, hologram scanlines and materialization progress in Milestone 9.
 */
export class EnvironmentClock implements FrameSystem {
  readonly id = 'environment' as const;

  readonly #uniforms = new Set<TimeUniform>();

  /** Registers a uniform and returns its unregister function, for effect cleanup. */
  add(uniform: TimeUniform): () => void {
    this.#uniforms.add(uniform);
    return () => {
      this.#uniforms.delete(uniform);
    };
  }

  get size(): number {
    return this.#uniforms.size;
  }

  update(_delta: Seconds, elapsed: Seconds): void {
    for (const uniform of this.#uniforms) {
      uniform.value = elapsed;
    }
  }
}

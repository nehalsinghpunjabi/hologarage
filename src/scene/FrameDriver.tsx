import { useFrame } from '@react-three/fiber';
import { useEffect } from 'react';
import { useServices } from '../hooks/services';

/**
 * The application's only `useFrame` (ADR-4).
 *
 * ## Priority, and why it matters (AV-2)
 *
 * React Three Fiber runs `useFrame` subscribers in ascending priority order, and — critically —
 * **stops rendering automatically as soon as any subscriber declares a priority above zero**,
 * on the assumption that the subscriber will render instead.
 *
 * `EffectComposer` from `@react-three/postprocessing` registers at priority 1 and does exactly
 * that. This driver therefore registers at priority 0: it runs first, every system mutates the
 * scene, and the composer then renders the result. Reversing the two would render the previous
 * frame's state every frame — a one-frame lag on all motion, which reads as sluggishness
 * without ever looking obviously broken.
 */
export function FrameDriver() {
  const { orchestrator } = useServices();

  useEffect(() => {
    orchestrator.start();
    return () => {
      orchestrator.stop();
    };
  }, [orchestrator]);

  useFrame((_state, delta) => {
    orchestrator.tick(delta, performance.now());
  }, 0);

  return null;
}

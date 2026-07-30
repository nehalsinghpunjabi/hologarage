import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { useServices } from '../hooks/services';
import { clearFault, report } from '../state/faults';

/**
 * WebGL context loss and recovery (FR-ERR-4).
 *
 * Context loss is normal, not exotic: a driver update, a GPU reset, laptop graphics switching,
 * or the browser reclaiming resources from a background tab will all trigger it. Handled badly
 * it presents as a permanently black canvas.
 *
 * Two details matter and are easy to get wrong:
 *
 *  1. **`preventDefault()` on the lost event is mandatory.** Without it the browser never fires
 *     `webglcontextrestored`, and recovery is impossible no matter what else is in place.
 *  2. **Geometries and textures survive; render targets do not.** Three.js re-uploads its own
 *     resources on restore because it retains the CPU-side data. The effect composer's targets
 *     are not covered by that, so the chain is remounted via `onRestored`.
 *
 * The orchestrator is stopped while the context is gone so systems do not integrate against a
 * dead renderer, and the fault is raised as `degraded` rather than `fatal` — the page is still
 * alive and usually recovers within a second.
 */
export function ContextLossGuard({ onRestored }: { readonly onRestored: () => void }) {
  const gl = useThree((state) => state.gl);
  const { orchestrator } = useServices();

  useEffect(() => {
    const canvas = gl.domElement;

    const handleLost = (event: Event): void => {
      event.preventDefault();
      orchestrator.stop();
      report(
        'WEBGL_CONTEXT_LOST',
        'degraded',
        'Graphics context was lost. Restoring…',
        'The GPU reset or the browser reclaimed the context. Rendering resumes automatically.',
      );
    };

    const handleRestored = (): void => {
      onRestored();
      orchestrator.start();
      clearFault('WEBGL_CONTEXT_LOST');
      console.info('[HoloGarage] WebGL context restored; effect chain rebuilt.');
    };

    canvas.addEventListener('webglcontextlost', handleLost);
    canvas.addEventListener('webglcontextrestored', handleRestored);

    return () => {
      canvas.removeEventListener('webglcontextlost', handleLost);
      canvas.removeEventListener('webglcontextrestored', handleRestored);
    };
  }, [gl, orchestrator, onRestored]);

  return null;
}

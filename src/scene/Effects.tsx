import {
  Bloom,
  DepthOfField,
  EffectComposer,
  ToneMapping,
  Vignette,
} from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import type { ReactElement } from 'react';
import { QUALITY_SETTINGS } from '../config/quality.config';
import { EFFECTS_CONFIG } from '../config/scene.config';
import { useAppStore } from '../state/store';

/**
 * The post-processing chain (ARCHITECTURE.md §12.1, NFR-VIS-1/5, B-3).
 *
 * ## Order is not arbitrary
 *
 * `DoF → Bloom → Vignette → ACES` — each step is a consequence of the one before:
 *
 *  - **Depth of field before bloom**, so out-of-focus emissives bloom with their blurred
 *    footprint. Reversed, sharp bloom halos would sit on top of blurred geometry, which is a
 *    distinctly cheap look.
 *  - **Bloom before tone mapping**, operating on HDR linear values. Applied afterwards it works
 *    on already-compressed values and produces the flat grey haze NFR-VIS-1 explicitly rejects.
 *  - **Tone mapping last**, so nothing downstream can reintroduce clipping.
 *
 * ## Threshold bloom, not selective bloom (ADR-9)
 *
 * The luminance threshold sits at 1.0, so only HDR-range emissives bloom. Selective bloom would
 * give exact control but needs a second full scene pass — roughly +6 ms, more than this entire
 * 4 ms budget. Discipline in what exceeds 1.0 buys the same result for free.
 *
 * ## Tone mapping ownership
 *
 * The renderer's own tone mapping is disabled in `SceneRoot`; ACES is applied here as the final
 * pass instead. Leaving both enabled would tone-map twice — the classic washed-out,
 * low-contrast result that is easy to mistake for a lighting problem.
 */
export function Effects() {
  const tier = useAppStore((state) => state.tier);
  const settings = QUALITY_SETTINGS[tier];

  const passes: ReactElement[] = [];

  if (settings.depthOfField) {
    passes.push(
      <DepthOfField
        key="dof"
        focusDistance={EFFECTS_CONFIG.depthOfField.focusDistance}
        focalLength={EFFECTS_CONFIG.depthOfField.focalLength}
        bokehScale={EFFECTS_CONFIG.depthOfField.bokehScale}
      />,
    );
  }

  passes.push(
    <Bloom
      key="bloom"
      luminanceThreshold={EFFECTS_CONFIG.bloom.luminanceThreshold}
      luminanceSmoothing={EFFECTS_CONFIG.bloom.luminanceSmoothing}
      intensity={EFFECTS_CONFIG.bloom.intensity}
      levels={settings.bloomMipLevels}
      mipmapBlur
    />,
    <Vignette
      key="vignette"
      offset={EFFECTS_CONFIG.vignette.offset}
      darkness={EFFECTS_CONFIG.vignette.darkness}
    />,
    <ToneMapping key="tonemap" mode={ToneMappingMode.ACES_FILMIC} />,
  );

  /* Keyed by tier so a tier change rebuilds the chain cleanly. Multisampling and the effect set
     both change with tier, and neither can be reconfigured in place. */
  return (
    <EffectComposer key={tier} multisampling={tier === 'performance' ? 0 : 4}>
      {passes}
    </EffectComposer>
  );
}

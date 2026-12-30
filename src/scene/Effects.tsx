import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { QUALITY_SETTINGS } from '../config/quality.config';
import { EFFECTS_CONFIG } from '../config/scene.config';
import { useAppStore } from '../state/store';

/**
 * The post-processing chain (ARCHITECTURE.md §12.1, NFR-VIS-1/5, B-3): bloom, then ACES.
 *
 * Bloom runs on linear HDR values and tone mapping comes last; the other way round, bloom works on
 * already-compressed colour and turns to grey haze. The renderer's own tone mapping is off
 * (`SceneRoot`), or the image would be mapped twice.
 *
 * Depth of field and vignette belonged to the garage and are gone. Neither can touch the webcam
 * feed, which is a separate element under this canvas, so all depth of field could blur was the car.
 *
 * Bloom is by luminance threshold rather than per object (ADR-9): selective bloom needs a second
 * scene pass.
 */
export function Effects() {
  const tier = useAppStore((state) => state.tier);

  /* Keyed by tier: bloom levels cannot be reconfigured in place. Multisampling stays on at every
     tier, because the car's outline against a real room is the first thing the eye checks. */
  return (
    <EffectComposer key={tier} multisampling={4}>
      <Bloom
        luminanceThreshold={EFFECTS_CONFIG.bloom.luminanceThreshold}
        luminanceSmoothing={EFFECTS_CONFIG.bloom.luminanceSmoothing}
        intensity={EFFECTS_CONFIG.bloom.intensity}
        levels={QUALITY_SETTINGS[tier].bloomMipLevels}
        mipmapBlur
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}

import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { QUALITY_SETTINGS } from '../config/quality.config';
import { useAppStore } from '../state/store';

/**
 * Sizes the drawing buffer by total pixels rather than by device pixel ratio alone.
 *
 * Post-processing cost follows the number of pixels, and this canvas is mostly empty ones. On
 * integrated graphics a full-HD window took 21 ms of GPU time with a pixel ratio of 1, so capping the
 * ratio was not enough of a cap. The webcam picture behind the car is 720p in any case; past that the
 * extra pixels only make the car sharper than the room it is in.
 */
export function PixelBudget() {
  const tier = useAppStore((state) => state.tier);
  const size = useThree((state) => state.size);
  const setDpr = useThree((state) => state.setDpr);

  useEffect(() => {
    const { maxPixelRatio, maxPixels } = QUALITY_SETTINGS[tier];
    const affordable = Math.sqrt(maxPixels / Math.max(size.width * size.height, 1));
    setDpr(Math.min(window.devicePixelRatio, maxPixelRatio, affordable));
  }, [tier, size.width, size.height, setDpr]);

  return null;
}

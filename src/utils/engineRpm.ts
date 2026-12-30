import { ENGINE_SOUND } from '../config/audio.config';

/** Engine speed `seconds` after the start gesture: crank, catch, flare, settle to idle. */
export function engineRpm(seconds: number): number {
  const { idleRpm, start } = ENGINE_SOUND;
  if (seconds < start.catchAt) {
    /* A starter labours against each compression, so the speed surges rather than holding. */
    return start.crankRpm * (1 + 0.18 * Math.sin(seconds * 48));
  }
  if (seconds < start.flareAt) {
    const t = (seconds - start.catchAt) / (start.flareAt - start.catchAt);
    return start.crankRpm + (start.flareRpm - start.crankRpm) * (1 - (1 - t) ** 2);
  }
  const t = Math.min((seconds - start.flareAt) / (start.idleAt - start.flareAt), 1);
  return idleRpm + (start.flareRpm - idleRpm) * (1 - t) ** 3;
}

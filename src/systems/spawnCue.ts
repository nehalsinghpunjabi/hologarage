import { SPAWN_PHASES } from '../animations/spawnTimeline';
import { whiteNoise } from './engineVoice';

/**
 * The spawn sound (FR-SPN-2): a shimmer that climbs while the particles gather, and a soft thump as
 * the pulse leaves the finished car. Timed from the same table as the picture.
 */
export function playSpawnCue(context: BaseAudioContext, output: AudioNode, at: number): void {
  const pulseAt = at + SPAWN_PHASES.solidify[0] / 1000;

  const shimmer = new GainNode(context, { gain: 0 });
  shimmer.gain.setValueAtTime(0, at);
  shimmer.gain.linearRampToValueAtTime(0.3, pulseAt - 0.1);
  shimmer.gain.exponentialRampToValueAtTime(0.001, pulseAt + 0.5);
  shimmer.connect(output);

  /* An open fifth and octave, gliding up an octave. */
  for (const [ratio, gain] of [
    [1, 0.5],
    [1.5, 0.3],
    [2.01, 0.25],
  ] as const) {
    const tone = new OscillatorNode(context, { type: 'triangle' });
    tone.frequency.setValueAtTime(165 * ratio, at);
    tone.frequency.exponentialRampToValueAtTime(330 * ratio, pulseAt);
    tone.connect(new GainNode(context, { gain })).connect(shimmer);
    tone.start(at);
    tone.stop(pulseAt + 0.6);
  }

  const air = new AudioBufferSourceNode(context, { buffer: whiteNoise(context, 2) });
  const sweep = new BiquadFilterNode(context, { type: 'bandpass', Q: 2.5 });
  sweep.frequency.setValueAtTime(500, at);
  sweep.frequency.exponentialRampToValueAtTime(5200, pulseAt);
  air
    .connect(sweep)
    .connect(new GainNode(context, { gain: 0.5 }))
    .connect(shimmer);
  air.start(at);
  air.stop(pulseAt + 0.6);

  const thump = new OscillatorNode(context);
  thump.frequency.setValueAtTime(150, pulseAt);
  thump.frequency.exponentialRampToValueAtTime(52, pulseAt + 0.3);
  const body = new GainNode(context, { gain: 0 });
  body.gain.setValueAtTime(0, pulseAt);
  body.gain.linearRampToValueAtTime(0.7, pulseAt + 0.012);
  body.gain.exponentialRampToValueAtTime(0.001, pulseAt + 0.55);
  thump.connect(body).connect(output);
  thump.start(pulseAt);
  thump.stop(pulseAt + 0.6);
}

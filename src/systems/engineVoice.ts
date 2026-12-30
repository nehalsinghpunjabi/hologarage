import { ENGINE_SOUND } from '../config/audio.config';
import { engineRpm } from '../utils/engineRpm';

/**
 * A V8 built from oscillators and noise (FR-AUD-3).
 *
 * An engine is a rhythm fast enough to be heard as a note. The note is the firing rate — 63 Hz at
 * idle — and its character comes from the crank turning underneath it at a quarter of that, so that no
 * four firings are quite alike. Hence one waveform a crank revolution long whose strong harmonics are
 * multiples of four and whose weak ones are not.
 *
 * ```
 * crank wave ×2 → saturate → exhaust filter ─┐
 * noise → filter → chopped at firing rate ───┴→ out
 * ```
 *
 * Saturation is what makes it audible at all on laptop speakers, which cannot play 63 Hz: it fills in
 * the overtones the ear reconstructs the missing note from.
 *
 * The whole start is scheduled in advance on the audio clock, so it plays smoothly whatever the frame
 * rate does, and can be rendered offline and measured.
 */
export interface EngineVoice {
  stop(): void;
}

/** Strength of each harmonic of one crank revolution. */
const CRANK_HARMONICS = [
  0, 0.16, 0.22, 0.12, 1, 0.1, 0.2, 0.08, 0.75, 0.08, 0.16, 0.08, 0.55, 0.05, 0.12, 0.05, 0.4,
];

const CURVE_STEP_S = 0.01;

export function startEngineVoice(
  context: BaseAudioContext,
  output: AudioNode,
  { at, cold }: { readonly at: number; readonly cold: boolean },
): EngineVoice {
  const { firingsPerRevolution, idleRpm, start, lope } = ENGINE_SOUND;
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  const track = <T extends AudioNode>(node: T): T => {
    nodes.push(node);
    return node;
  };

  /* One control signal, crank frequency in hertz, drives everything that depends on speed. */
  const crank = track(new ConstantSourceNode(context, { offset: idleRpm / 60 }));
  sources.push(crank);
  const curve = (value: (rpm: number, seconds: number) => number): Float32Array => {
    const steps = Math.ceil(start.idleAt / CURVE_STEP_S);
    return Float32Array.from({ length: steps + 1 }, (_, i) => {
      const seconds = (i / steps) * start.idleAt;
      return value(engineRpm(seconds), seconds);
    });
  };
  if (cold)
    crank.offset.setValueCurveAtTime(
      curve((rpm) => rpm / 60),
      at,
      start.idleAt,
    );

  for (const { hz, depth } of lope) {
    const wobble = track(new OscillatorNode(context, { frequency: hz }));
    sources.push(wobble);
    wobble
      .connect(track(new GainNode(context, { gain: (idleRpm / 60) * depth })))
      .connect(crank.offset);
  }

  const mix = track(new GainNode(context, { gain: 1 }));

  /* Tone. The second oscillator is a hair sharp: two banks of cylinders, never quite in step. */
  const wave = context.createPeriodicWave(
    new Float32Array(CRANK_HARMONICS.length),
    Float32Array.from(CRANK_HARMONICS),
  );
  const saturate = track(new WaveShaperNode(context, { curve: softClip(2.6), oversample: '2x' }));
  for (const detune of [0, 7]) {
    const tone = track(new OscillatorNode(context, { frequency: 0, periodicWave: wave, detune }));
    sources.push(tone);
    crank.connect(tone.frequency);
    tone.connect(track(new GainNode(context, { gain: 0.5 }))).connect(saturate);
  }
  const exhaust = track(new BiquadFilterNode(context, { type: 'lowpass', Q: 0.8 }));
  brightness(exhaust.frequency, 1100, 0.9);
  saturate
    .connect(exhaust)
    .connect(track(new GainNode(context, { gain: 0.55 })))
    .connect(mix);

  /* Breath. Noise let through once per firing, which is what makes it exhaust and not wind. */
  const noise = track(
    new AudioBufferSourceNode(context, { buffer: whiteNoise(context, 2), loop: true }),
  );
  sources.push(noise);
  const pipe = track(new BiquadFilterNode(context, { type: 'bandpass', Q: 0.7 }));
  brightness(pipe.frequency, 750, 0.4);
  const chop = track(new GainNode(context, { gain: 0.5 }));
  const firing = track(new OscillatorNode(context, { frequency: 0 }));
  sources.push(firing);
  crank
    .connect(track(new GainNode(context, { gain: firingsPerRevolution })))
    .connect(firing.frequency);
  firing.connect(track(new GainNode(context, { gain: 0.5 }))).connect(chop.gain);
  noise
    .connect(pipe)
    .connect(chop)
    .connect(track(new GainNode(context, { gain: 0.5 })))
    .connect(mix);

  /* Overall loudness: quiet on the starter, loudest on the flare. */
  const level = track(new GainNode(context, { gain: cold ? 0 : 1 }));
  if (cold) {
    level.gain.setValueCurveAtTime(
      curve((rpm, seconds) => {
        const fadeIn = Math.min(seconds / 0.03, 1);
        if (seconds < start.catchAt) return 0.4 * fadeIn;
        return 1 + (1.3 * (rpm - idleRpm)) / start.flareRpm;
      }),
      at,
      start.idleAt,
    );
  }
  /* The harmonics pile up off-centre; DC would eat headroom and click on mute. */
  mix
    .connect(track(new BiquadFilterNode(context, { type: 'highpass', frequency: 32 })))
    .connect(level)
    .connect(output);

  for (const source of sources) source.start(at);

  return {
    stop() {
      for (const source of sources) source.stop();
      for (const node of nodes) node.disconnect();
    },
  };

  /** Opens a filter with engine speed: `base` hertz at idle, plus `perRpm` for each rpm above it. */
  function brightness(frequency: AudioParam, base: number, perRpm: number): void {
    frequency.value = base;
    if (!cold) return;
    frequency.setValueCurveAtTime(
      curve((rpm) => Math.max(base + (rpm - idleRpm) * perRpm, 160)),
      at,
      start.idleAt,
    );
  }
}

export function whiteNoise(context: BaseAudioContext, seconds: number): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate * seconds, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

function softClip(drive: number): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * drive));
}

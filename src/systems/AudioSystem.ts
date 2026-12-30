import { Vector3 } from 'three';
import { AUDIO_CONFIG } from '../config/audio.config';
import { useAppStore } from '../state/store';
import type { FrameSystem } from '../types/system';
import type { EngineController } from './EngineController';
import { startEngineVoice, type EngineVoice } from './engineVoice';
import { playSpawnCue } from './spawnCue';
import type { SpawnSystem } from './SpawnSystem';
import type { Stage } from './stageProjection';
import type { VehicleNodes } from './vehicleNodes';

/**
 * Turns what the other systems did this frame into sound (FR-AUD-1…5).
 *
 * It watches rather than being told: the spawn and the engine do not know sound exists.
 *
 * Browsers keep audio silent until the user clicks or presses a key, and a hand gesture is neither. So
 * the context is created on the first of those, and anything already running joins in: an engine started
 * in silence is heard idling, without its start being replayed late.
 */
export class AudioSystem implements FrameSystem {
  readonly id = 'audio' as const;

  readonly #spawn: SpawnSystem;
  readonly #engine: EngineController;
  readonly #nodes: VehicleNodes;
  readonly #stage: Stage;

  #context: AudioContext | null = null;
  #master: GainNode | null = null;
  #panner: PannerNode | null = null;
  #voice: EngineVoice | null = null;
  #wasSpawned = false;
  #wasRunning = false;
  readonly #position = new Vector3();
  readonly #unsubscribe: () => void;

  constructor(spawn: SpawnSystem, engine: EngineController, nodes: VehicleNodes, stage: Stage) {
    this.#spawn = spawn;
    this.#engine = engine;
    this.#nodes = nodes;
    this.#stage = stage;
    window.addEventListener('click', this.#unlock);
    window.addEventListener('keyup', this.#unlock);
    document.addEventListener('visibilitychange', this.#visibility);
    this.#unsubscribe = useAppStore.subscribe((state) => state.muted, this.#applyVolume);
  }

  update(): void {
    const { spawned } = this.#spawn;
    const { running } = this.#engine;
    const context = this.#context;

    if (context !== null && this.#master !== null && this.#panner !== null) {
      if (spawned && !this.#wasSpawned) {
        const gain = new GainNode(context, { gain: AUDIO_CONFIG.spawnGain });
        playSpawnCue(context, gain, context.currentTime);
        gain.connect(this.#master);
      }
      if (running && this.#voice === null) {
        this.#voice = startEngineVoice(context, this.#panner, {
          at: context.currentTime,
          cold: !this.#wasRunning,
        });
      } else if (!running && this.#voice !== null) {
        this.#voice.stop();
        this.#voice = null;
      }
      this.#follow(this.#panner);
    }

    this.#wasSpawned = spawned;
    this.#wasRunning = running;
  }

  dispose(): void {
    window.removeEventListener('click', this.#unlock);
    window.removeEventListener('keyup', this.#unlock);
    document.removeEventListener('visibilitychange', this.#visibility);
    this.#unsubscribe();
    void this.#context?.close();
    this.#context = null;
  }

  /** Keeps the engine's sound where the car is on screen (FR-AUD-5). */
  #follow(panner: PannerNode): void {
    const { anchor } = this.#nodes;
    const { camera } = this.#stage;
    if (anchor === null || camera === null) return;
    /* The listener stays at the audio origin, so the car's position relative to the camera is all
       it needs. */
    camera.worldToLocal(this.#position.copy(anchor.position));
    panner.positionX.value = this.#position.x;
    panner.positionY.value = this.#position.y;
    panner.positionZ.value = this.#position.z;
  }

  #unlock = (): void => {
    if (this.#context !== null) {
      if (this.#context.state === 'suspended' && !document.hidden) void this.#context.resume();
      return;
    }
    const context = new AudioContext({ latencyHint: 'interactive' });
    this.#context = context;
    this.#master = new GainNode(context, { gain: 0 });
    /* The limiter catches the peaks when the flare and the spawn coincide. */
    this.#master
      .connect(new DynamicsCompressorNode(context, { threshold: -8, ratio: 8 }))
      .connect(context.destination);

    this.#panner = new PannerNode(context, { panningModel: 'equalpower', refDistance: 1.6 });
    this.#panner
      .connect(new GainNode(context, { gain: AUDIO_CONFIG.engineGain }))
      .connect(this.#master);

    useAppStore.getState().setAudioUnlocked(true);
    this.#applyVolume();
  };

  #applyVolume = (): void => {
    if (this.#context === null || this.#master === null) return;
    const { muted, masterVolume } = useAppStore.getState();
    this.#master.gain.setTargetAtTime(
      muted ? 0 : masterVolume,
      this.#context.currentTime,
      AUDIO_CONFIG.muteFadeMs / 1000 / 3,
    );
  };

  /* The frame loop stops with the tab; an engine left running in a hidden one is just a noise. */
  #visibility = (): void => {
    if (this.#context === null) return;
    void (document.hidden ? this.#context.suspend() : this.#context.resume());
  };
}

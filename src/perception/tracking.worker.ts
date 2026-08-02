/* The worker's DOM lib lacks the runtime-only MediaStreamTrackProcessor declaration. */
/* eslint-disable @typescript-eslint/no-unnecessary-condition */
import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from '@mediapipe/tasks-vision';
import { LANDMARK_COUNT, TRACKING_CONFIG } from '../config/tracking.config';
const scope = self;
const post = (message: unknown, transfer?: Transferable[]): void => {
  (self as unknown as { postMessage(value: unknown, items?: Transferable[]): void }).postMessage(
    message,
    transfer,
  );
};
const components = LANDMARK_COUNT * 3;
let landmarker: HandLandmarker | null = null;
let paused = false;
let reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
scope.onmessage = async (event: MessageEvent<{ type: string; track?: MediaStreamTrack }>) => {
  try {
    if (event.data.type === 'init') {
      const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      landmarker = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/mediapipe/hand_landmarker.task', delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: TRACKING_CONFIG.maxHands,
      });
      post({ type: 'ready' });
    } else if (event.data.type === 'bind') {
      const Processor = (
        scope as unknown as {
          MediaStreamTrackProcessor: new (input: { track: MediaStreamTrack }) => {
            readable: ReadableStream<VideoFrame>;
          };
        }
      ).MediaStreamTrackProcessor;
      reader = new Processor({ track: event.data.track! }).readable.getReader();
      void loop();
    } else if (event.data.type === 'suspend') paused = true;
    else if (event.data.type === 'resume') paused = false;
  } catch {
    post({ type: 'error' });
  }
};
async function loop(): Promise<void> {
  while (reader !== null) {
    const next = await reader.read();
    if (next.done || next.value === undefined) return;
    const frame = next.value;
    if (!paused && landmarker !== null) {
      const started = performance.now();
      const result = landmarker.detectForVideo(frame, started);
      const landmarks = new Float32Array(TRACKING_CONFIG.maxHands * components);
      const world = new Float32Array(TRACKING_CONFIG.maxHands * components);
      const hands: ('left' | 'right')[] = [];
      const confidence: number[] = [];
      pack(result, landmarks, world, hands, confidence);
      post(
        {
          type: 'sample',
          timestamp: started,
          inferenceMs: performance.now() - started,
          handCount: hands.length,
          landmarks: landmarks.buffer,
          world: world.buffer,
          hands,
          confidence,
        },
        [landmarks.buffer, world.buffer],
      );
    }
    frame.close();
  }
}
function pack(
  result: HandLandmarkerResult,
  landmarks: Float32Array,
  world: Float32Array,
  hands: ('left' | 'right')[],
  confidence: number[],
): void {
  for (let h = 0; h < Math.min(result.landmarks.length, TRACKING_CONFIG.maxHands); h++) {
    const category = result.handedness[h]?.[0];
    hands.push(category?.categoryName === 'Left' ? 'left' : 'right');
    confidence.push(category?.score ?? 0);
    for (let i = 0; i < LANDMARK_COUNT; i++) {
      const p = result.landmarks[h]?.[i];
      const w = result.worldLandmarks[h]?.[i];
      const base = h * components + i * 3;
      if (p !== undefined) {
        landmarks[base] = p.x;
        landmarks[base + 1] = p.y;
        landmarks[base + 2] = p.z;
      }
      if (w !== undefined) {
        world[base] = w.x;
        world[base + 1] = w.y;
        world[base + 2] = w.z;
      }
    }
  }
}

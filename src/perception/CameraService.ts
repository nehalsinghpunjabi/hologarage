import { CAMERA_CONFIG } from '../config/tracking.config';
import { clearFault, report } from '../state/faults';

/** The sole owner of getUserMedia and its tracks. */
export class CameraService {
  #stream: MediaStream | null = null;

  /**
   * What the "Retry" action on a camera fault should run.
   *
   * It defaults to reopening the camera, but that is only half the job: acquiring a stream does
   * not bind it to a tracking source, so a user who denied permission, granted it, and pressed
   * Retry got a live camera and no hand tracking. `TrackingRuntime` passes its own `start`, which
   * reopens the camera *and* selects a source and binds it — the whole sequence the failure
   * interrupted.
   */
  readonly #retry: () => void;

  constructor(retry?: () => void) {
    this.#retry = retry ?? ((): void => void this.start());
  }
  get stream(): MediaStream | null {
    return this.#stream;
  }
  async start(): Promise<MediaStream> {
    this.stop();
    try {
      this.#stream = await navigator.mediaDevices.getUserMedia({
        video: { ...CAMERA_CONFIG.preferred, facingMode: CAMERA_CONFIG.facingMode },
        audio: false,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'OverconstrainedError') {
        try {
          this.#stream = await navigator.mediaDevices.getUserMedia({
            video: { ...CAMERA_CONFIG.fallback, facingMode: CAMERA_CONFIG.facingMode },
            audio: false,
          });
        } catch (fallbackError) {
          this.#report(fallbackError);
          throw fallbackError;
        }
      } else {
        this.#report(error);
        throw error;
      }
    }
    clearFault('CAMERA_DENIED');
    clearFault('CAMERA_ABSENT');
    clearFault('CAMERA_BUSY');
    clearFault('CAMERA_CONSTRAINTS');
    return this.#stream;
  }
  stop(): void {
    this.#stream?.getTracks().forEach((track) => {
      track.stop();
    });
    this.#stream = null;
  }
  #report(error: unknown): void {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotAllowedError')
      report(
        'CAMERA_DENIED',
        'degraded',
        'Camera permission was denied.',
        'Allow camera access and retry.',
        this.#retry,
      );
    else if (name === 'NotFoundError')
      report('CAMERA_ABSENT', 'degraded', 'No camera was found on this device.');
    else if (name === 'NotReadableError')
      report('CAMERA_BUSY', 'degraded', 'Another application is using the camera.');
    else if (name === 'OverconstrainedError')
      report(
        'CAMERA_CONSTRAINTS',
        'degraded',
        'This camera cannot meet the required video constraints.',
      );
    else
      report(
        'CAMERA_UNKNOWN',
        'degraded',
        'Camera initialization failed.',
        error instanceof Error ? error.message : String(error),
      );
  }
}

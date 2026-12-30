import { useEffect, useRef, useState } from 'react';
import { INTERACTION_PLANE } from '../config/spatial.config';
import { useServices } from '../hooks/services';

/**
 * The webcam feed, presented as the application's backdrop.
 *
 * This is what makes the experience camera-first rather than a 3D room: the user is the
 * background, and the hologram is composited over them by the transparent WebGL canvas stacked
 * above this element.
 *
 * ## Why a video element and not a WebGL texture
 *
 * Uploading each frame to a texture and drawing a full-screen quad would cost a per-frame
 * `texImage2D` of a 1280×720 surface plus a draw call, for a result the compositor already
 * produces for free. The browser can present a `<video>` on its own layer, often without ever
 * touching the main thread. The 3D scene keeps its own canvas with `alpha: true` on top.
 *
 * ## Mirroring
 *
 * A camera feed shown unmirrored reads as someone else's hand: raising your right hand moves the
 * image's left. The feed is flipped horizontally to make it behave like a mirror, and
 * `INTERACTION_PLANE.mirrorX` applies the *same* flip when landmarks are projected into the
 * scene. The two must agree — flipping only one of them puts the hologram on the opposite side of
 * the screen from the hand holding it, which is the single most disorienting thing this app could
 * do. They are driven from one constant for that reason.
 *
 * ## Fit
 *
 * `object-fit: cover` keeps the feed's aspect ratio and crops the overflow, so the image is never
 * stretched at any viewport shape, including tall phone screens. Cropping is the right trade here:
 * letterboxing would leave dead bars that break the illusion that the camera *is* the world.
 */
export function CameraFeed() {
  const { tracking, stage } = useServices();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);

  useEffect(() => tracking.onStream(setStream), [tracking]);

  useEffect(() => {
    const video = videoRef.current;
    if (video === null) return;

    video.srcObject = stream;
    if (stream === null) return;

    /* `play()` rejects if the element is detached or the stream ends mid-call. Neither is
       actionable and neither should surface as an unhandled rejection, but a muted autoplaying
       video that silently fails to start would leave a black screen with no explanation — so the
       failure is logged rather than swallowed. */
    void video.play().catch((error: unknown) => {
      console.warn('[HoloGarage] Camera preview could not start.', error);
    });

    return () => {
      video.srcObject = null;
    };
  }, [stream]);

  return (
    <video
      ref={videoRef}
      className="camera-feed"
      /* Required for autoplay without a user gesture, and there is no audio track anyway. */
      muted
      playsInline
      /* Decorative: the feed carries no information a screen reader can use, and the app's state
         is announced by the HUD. */
      aria-hidden="true"
      /* Fires again if the device changes shape mid-stream, as a rotated phone does. */
      onResize={({ currentTarget: { videoWidth, videoHeight } }) => {
        if (videoHeight > 0) stage.feedAspect = videoWidth / videoHeight;
      }}
      data-mirrored={INTERACTION_PLANE.mirrorX}
    />
  );
}

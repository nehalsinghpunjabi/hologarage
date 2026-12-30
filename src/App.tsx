import { Suspense, lazy } from 'react';
import { APP_CONFIG } from './config/app.config';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ServicesProvider } from './hooks/services';
import { SceneRoot } from './scene/SceneRoot';
import { CameraFeed } from './ui/CameraFeed';
import { CapabilityGate } from './ui/CapabilityGate';
import { DevOverlay } from './ui/DevOverlay';
import { FaultList } from './ui/FaultList';
import { GestureCheatSheet } from './ui/GestureCheatSheet';
import { Hud } from './ui/Hud';
import { SoundButton } from './ui/SoundButton';

/* Folds to `null` in production, which removes the module as well as the element. */
const GateSession =
  __PERF_ENABLED__ && new URLSearchParams(location.search).has('gate')
    ? lazy(() => import('./dev/GateSession'))
    : null;

/**
 * Application shell.
 *
 * The nesting encodes ARCHITECTURE.md §14.3: the scene and the overlay sit in separate error
 * boundaries so a failure in one cannot remove the other. A crash while rendering HUD text must
 * not take down the scene, and a scene failure must not remove the diagnostics that would
 * explain it.
 *
 * The developer overlay is gated on `__DEV__` **first**, then on the config toggle. The order
 * matters and is not stylistic: `__DEV__` is a Vite `define` replaced with the literal `false`
 * in production, so the whole expression folds away, `DevOverlay` becomes unreferenced, and the
 * bundler drops the module and everything it imports.
 *
 * Gating on `APP_CONFIG.showDevOverlay` alone does **not** work. A property access on an
 * imported object is not something the minifier will constant-fold, so the overlay shipped in
 * the production bundle — verified by finding its strings in `dist/`. The config flag remains
 * the single developer-facing toggle; `__DEV__` is what makes the removal real.
 */
export function App() {
  return (
    <ServicesProvider>
      <CapabilityGate>
        <main className="app">
          {/* Behind the canvas, in its own boundary: if the feed fails the hologram must still
              render, and if the scene fails the user should still see themselves. */}
          <ErrorBoundary name="Camera">
            <CameraFeed />
          </ErrorBoundary>

          <ErrorBoundary name="Scene">
            <SceneRoot />
          </ErrorBoundary>

          <ErrorBoundary name="Overlay">
            <div className="overlay">
              <Hud />
              <FaultList />
            </div>
            <div className="overlay overlay--bottom">
              <SoundButton />
              <GestureCheatSheet />
            </div>
          </ErrorBoundary>

          {__DEV__ && APP_CONFIG.showDevOverlay && (
            <ErrorBoundary name="Diagnostics">
              <DevOverlay />
            </ErrorBoundary>
          )}
          {GateSession !== null && (
            <Suspense>
              <GateSession />
            </Suspense>
          )}
        </main>
      </CapabilityGate>
    </ServicesProvider>
  );
}

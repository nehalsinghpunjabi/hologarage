import { ErrorBoundary } from './components/ErrorBoundary';
import { ServicesProvider } from './hooks/services';
import { BootStatus } from './ui/BootStatus';
import { CapabilityGate } from './ui/CapabilityGate';
import { FaultList } from './ui/FaultList';

/**
 * Application shell.
 *
 * The nesting encodes ARCHITECTURE.md §14.3: the scene and the overlay are wrapped in separate
 * boundaries so a failure in one cannot remove the other. The 3D canvas mounts inside the
 * `scene` boundary in Milestone 5; the overlay boundary already holds the real diagnostics
 * surface.
 */
export function App() {
  return (
    <ServicesProvider>
      <CapabilityGate>
        <main className="app">
          <ErrorBoundary name="Scene">
            {/* Milestone 5 mounts the R3F canvas here. */}
            <div className="scene-slot" aria-hidden="true" />
          </ErrorBoundary>

          <ErrorBoundary name="Overlay">
            <div className="overlay">
              <BootStatus />
              <FaultList />
            </div>
          </ErrorBoundary>
        </main>
      </CapabilityGate>
    </ServicesProvider>
  );
}

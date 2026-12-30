import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createAppServices, type AppServices } from '../systems/services';
import { useAppStore } from '../state/store';
import { SOFTWARE_RENDERER_TIER } from '../config/quality.config';

/**
 * The React ↔ services bridge (ARCHITECTURE.md §3.1: `hooks/` is the only sanctioned place
 * where React reaches a system or subscribes to the store).
 *
 * This module exports both a provider and its accessor hook. That is why `hooks/` is exempt
 * from the `react-refresh/only-export-components` rule: splitting a context from its accessor
 * produces worse code purely to satisfy a tooling constraint.
 */

const ServicesContext = createContext<AppServices | null>(null);

export function ServicesProvider({ children }: { children: ReactNode }) {
  const [services, setServices] = useState<AppServices | null>(null);

  /**
   * Creation and disposal must be **symmetric**, both inside the same effect.
   *
   * The previous shape — create via `useRef` during render, dispose in an effect cleanup — is
   * broken under StrictMode. React runs effects setup → cleanup → setup on the *same* component
   * instance, and refs survive that cycle, so the one and only container was created once and
   * disposed once: metric providers unregistered themselves, the frame orchestrator stopped, and
   * the disposal registry closed. The app then ran with no telemetry and no frame loop, which
   * presented as "No metric providers registered" and a blank FPS readout.
   *
   * Creating inside the effect makes each setup produce a container and each cleanup dispose
   * exactly that container. StrictMode's extra cycle builds and tears down one throwaway instance
   * — which is precisely the leak check it exists to perform — and leaves the final one live.
   */
  useEffect(() => {
    const instance = createAppServices();
    setServices(instance);
    return () => {
      instance.dispose();
    };
  }, []);

  const setCapabilities = useAppStore((state) => state.setCapabilities);
  const setPhase = useAppStore((state) => state.setPhase);
  const setTier = useAppStore((state) => state.setTier);
  const raiseFault = useAppStore((state) => state.raiseFault);

  useEffect(() => {
    if (services === null) return;
    const { capabilities } = services;
    setCapabilities(capabilities);

    if (!capabilities.supported) {
      const missing = capabilities.missingRequired.map((entry) => entry.label).join(', ');
      raiseFault({
        code: 'PLATFORM_UNSUPPORTED',
        severity: 'fatal',
        message: `HoloGarage needs browser features this device does not provide: ${missing}.`,
        detail: 'See NFR-PLT-2. Chromium 120 or newer is the supported target.',
      });
      setPhase('unsupported');
      return;
    }

    /* NFR-PLT-5: a software rasterizer cannot hold the frame budget, so start at the lowest
       tier rather than demoting through two failures first. */
    if (capabilities.softwareRenderer) {
      setTier(SOFTWARE_RENDERER_TIER, 'auto');
      raiseFault({
        code: 'BUDGET_EXCEEDED',
        severity: 'warning',
        message: 'No hardware graphics acceleration detected. Running at reduced quality.',
        detail: 'WebGL reports a software renderer.',
      });
    }

    /* FR-BOOT-1: the environment becomes live before any permission is requested. */
    setPhase('environment');
    /* Camera and vehicle load in parallel; neither gates the other (ARCHITECTURE.md §4.1). */
    void services.tracking.start();
    void services.vehicle.load();
  }, [services, setCapabilities, setPhase, setTier, raiseFault]);

  /* Children mount only once the container exists. One extra render is the price of keeping
     construction and teardown in the same effect. */
  if (services === null) return null;

  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (services === null) {
    throw new Error('useServices must be used within a <ServicesProvider>.');
  }
  return services;
}

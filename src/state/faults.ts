import type { FaultCode, FaultInput, FaultSeverity } from '../types/fault';
import { useAppStore } from './store';

/**
 * Fault reporting for non-React code (ARCHITECTURE.md §14.1).
 *
 * Every layer reports faults through these functions, including `perception/` and `models/`
 * which sit below `systems/`. Because the store is a sink that any layer may import, this
 * introduces no cycle — which is precisely why the registry lives in state rather than in an
 * injected service.
 *
 * A subsystem reports; it does not decide what happens to the application. Only `fatal` blocks
 * the experience, and only the capability gate raises one.
 */

export function raiseFault(fault: FaultInput): void {
  useAppStore.getState().raiseFault(fault);
}

/** Convenience for the common case: a specific message with a severity and optional detail. */
export function report(
  code: FaultCode,
  severity: FaultSeverity,
  message: string,
  detail?: string,
  recovery?: () => void,
): void {
  const fault: FaultInput = {
    code,
    severity,
    message,
    ...(detail === undefined ? {} : { detail }),
    ...(recovery === undefined ? {} : { recovery }),
  };
  raiseFault(fault);
}

export function clearFault(code: FaultCode): void {
  useAppStore.getState().clearFault(code);
}

export function clearAllFaults(): void {
  useAppStore.getState().clearAllFaults();
}

/** True when any fault currently blocks the experience. */
export function hasFatalFault(): boolean {
  return useAppStore.getState().faults.some((fault) => fault.severity === 'fatal');
}

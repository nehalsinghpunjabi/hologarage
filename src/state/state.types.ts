import type { StateCreator } from 'zustand';
import type { Fault, FaultCode, FaultInput } from '../types/fault';
import type { GestureId } from '../types/gesture';
import type { CapabilityReport, LifecyclePhase } from '../types/session';
import type { QualityTier } from '../types/quality';
import type { ConfidenceBand, TrackingStatus } from '../types/tracking';
import type { Hertz, Milliseconds, Normalized } from '../types/units';
import type {
  DoorState,
  PanelId,
  PartId,
  VehicleStatus,
  VehicleValidationSummary,
  WheelId,
} from '../types/vehicle';

/**
 * Store contracts (ARCHITECTURE.md §5).
 *
 * Slice *interfaces* live here rather than beside their creators so that `store.ts` and the
 * slice modules cannot form an import cycle: this module imports no slice, and every slice
 * imports only this module. The cycle rule is enforced by lint, so the alternative is not
 * "slightly untidy", it is "does not build".
 *
 * ## The cold-state rule (ADR-3)
 *
 * **Only discrete, semantic state belongs here.** Continuous numeric state — landmark
 * positions, door angles in radians, wheel angular velocity, materialization progress — lives
 * in pre-allocated structs owned by its system and is never reachable from a React component.
 *
 * A door's *state* changes a handful of times per session and drives HUD text: cold.
 * A door's *angle* changes 60 times a second and drives a quaternion: hot.
 *
 * The one sanctioned exception is `DiagnosticsSlice`, which carries numbers that are inherently
 * for display. They are written by the orchestrator's telemetry flush at 10 Hz, never per
 * frame (FR-HUD-4).
 */

export interface SessionSlice {
  readonly phase: LifecyclePhase;
  readonly capabilities: CapabilityReport | null;
  setPhase: (phase: LifecyclePhase) => void;
  setCapabilities: (report: CapabilityReport) => void;
}

export interface TrackingSlice {
  readonly trackingStatus: TrackingStatus;
  readonly handCount: number;
  readonly confidence: ConfidenceBand;
  /** Which `HandTrackingSource` implementation is live (ADR-2). Null until selected. */
  readonly trackingSource: 'worker' | 'main' | null;
  setTrackingStatus: (status: TrackingStatus) => void;
  setHandPresence: (handCount: number, confidence: ConfidenceBand) => void;
  setTrackingSource: (source: 'worker' | 'main' | null) => void;
}

export interface GestureSlice {
  /** The most recent discrete gesture to fire — edge-triggered, so this is an event record. */
  readonly lastDiscrete: GestureId | null;
  readonly lastDiscreteAt: Milliseconds;
  /** The level-driven gesture currently held, if any. */
  readonly activeContinuous: GestureId | null;
  setLastDiscrete: (gesture: GestureId, at: Milliseconds) => void;
  setActiveContinuous: (gesture: GestureId | null) => void;
}

export interface SelectionSlice {
  readonly hovered: PartId | null;
  readonly selected: PartId | null;
  setHovered: (part: PartId | null) => void;
  setSelected: (part: PartId | null) => void;
}

export interface VehicleSlice {
  readonly vehicleStatus: VehicleStatus;
  /** Result of validating the model against the §9 asset contract (FR-AST-7). */
  readonly validation: VehicleValidationSummary | null;
  setVehicleStatus: (status: VehicleStatus) => void;
  setValidation: (summary: VehicleValidationSummary | null) => void;
}

export interface InteractionSlice {
  readonly doors: Readonly<Record<PanelId, DoorState>>;
  readonly engineRunning: boolean;
  readonly wheelsSpinning: Readonly<Record<WheelId, boolean>>;
  setDoorState: (door: PanelId, state: DoorState) => void;
  setEngineRunning: (running: boolean) => void;
  setWheelSpinning: (wheel: WheelId, spinning: boolean) => void;
}

export interface QualitySlice {
  readonly tier: QualityTier;
  /** True once the user pins a tier, which disables automatic demotion and promotion. */
  readonly userOverride: boolean;
  readonly demotions: number;
  setTier: (tier: QualityTier, source: 'auto' | 'user') => void;
}

export interface AudioSlice {
  /** Web Audio remains suspended until a user gesture unlocks it (FR-AUD-1). */
  readonly audioUnlocked: boolean;
  readonly muted: boolean;
  readonly masterVolume: Normalized;
  setAudioUnlocked: (unlocked: boolean) => void;
  setMuted: (muted: boolean) => void;
  setMasterVolume: (volume: Normalized) => void;
}

/** Telemetry written by the orchestrator at 10 Hz, plus the fault registry (ARCHITECTURE §14.1). */
export interface DiagnosticsSlice {
  readonly fps: Hertz;
  readonly frameP90: Milliseconds;
  readonly inferenceHz: Hertz;
  readonly sampleAge: Milliseconds;
  readonly faults: readonly Fault[];
  setTelemetry: (telemetry: {
    fps: Hertz;
    frameP90: Milliseconds;
    inferenceHz: Hertz;
    sampleAge: Milliseconds;
  }) => void;
  raiseFault: (fault: FaultInput) => void;
  clearFault: (code: FaultCode) => void;
  clearAllFaults: () => void;
}

export type AppState = SessionSlice &
  TrackingSlice &
  GestureSlice &
  SelectionSlice &
  VehicleSlice &
  InteractionSlice &
  QualitySlice &
  AudioSlice &
  DiagnosticsSlice;

/**
 * Slice creators are typed against the whole store so that a cross-slice read is at least
 * *possible* in an emergency — but doing so is against convention. Cross-slice reactions
 * belong in explicit subscriptions registered at startup, not inside a slice, because a slice
 * that reaches into another slice's state is the first step toward an unmaintainable store.
 */
export type SliceCreator<T> = StateCreator<
  AppState,
  [['zustand/subscribeWithSelector', never]],
  [],
  T
>;

import { probeCapabilities } from '../utils/capabilities';
import { DisposalRegistry } from '../utils/disposal';
import { MetricRegistry } from '../utils/metrics';
import { createPerfProbe, type PerfProbe } from '../utils/perf';
import type { CapabilityReport } from '../types/session';
import { EnvironmentClock } from './EnvironmentClock';
import { FrameOrchestrator } from './FrameOrchestrator';
import { QualityController } from './QualityController';
import { TelemetrySystem } from './TelemetrySystem';
import { TrackingRuntime } from '../perception/TrackingRuntime';
import { createTrackingSignals } from '../perception/TrackingSignals';
import { GestureSystem } from '../gestures/GestureSystem';
import { IntentSystem } from '../intent/IntentSystem';
import { createGestureMetricProvider } from './gestureMetrics';
import { VehicleRuntime } from './VehicleRuntime';
import { createVehicleNodes, type VehicleNodes } from './vehicleNodes';
import { createStage, type Stage } from './stageProjection';
import { SpawnSystem } from './SpawnSystem';
import { HologramAnchorSystem } from './HologramAnchorSystem';
import { SelectionSystem } from './SelectionSystem';
import { AudioSystem } from './AudioSystem';
import { PanelController } from './PanelController';
import { EngineController } from './EngineController';
import { WheelController } from './WheelController';
import { createIntentDispatcher } from './IntentDispatcher';
import { createVehicleMetricProvider } from './vehicleMetrics';

/**
 * The composition root (ARCHITECTURE.md §5.4, ADR-12).
 *
 * ## Why a container rather than module singletons
 *
 * Systems are plain classes with `update(dt)` and a lifetime independent of React
 * reconciliation — a controller midway through an animation must not be destroyed and rebuilt
 * because a parent re-rendered.
 *
 * Dependencies are ordinary constructor arguments. No decorators, no reflection, no string
 * tokens: every system's dependencies are visible in its signature, and a test can construct one
 * with fakes. Module-level singletons were rejected because they cannot be disposed, cannot be
 * substituted, and make construction order implicit.
 *
 * ## What is built here and what is not
 *
 * Services that need no renderer are built here. Systems that require the WebGL context or a
 * scene node — `RenderStatsSystem`, `CameraDriftSystem` — are constructed inside the scene where
 * those exist, and register themselves into the orchestrator. The orchestrator's ordered list is
 * what keeps their execution order deterministic regardless of where they were created.
 */
export interface AppServices {
  /** Frame instrumentation. A no-op implementation in production builds. */
  readonly perf: PerfProbe;
  /** Root disposal scope. Every resource registers here or in a child scope. */
  readonly disposal: DisposalRegistry;
  /** Platform probe results, resolved once at startup. */
  readonly capabilities: CapabilityReport;
  /** Developer-overlay metric sources. Providers register; the overlay renders what it finds. */
  readonly metrics: MetricRegistry;
  /** The single owner of the frame loop (ADR-4). */
  readonly orchestrator: FrameOrchestrator;
  /** Shared clock for GPU-animated environment uniforms. */
  readonly environmentClock: EnvironmentClock;
  readonly tracking: TrackingRuntime;
  /** Gesture evaluation for every tracked hand (FR-GST-1..9). */
  readonly gestures: GestureSystem;
  /** The seam between recognition and behaviour (ARCHITECTURE.md §1.2). */
  readonly intents: IntentSystem;
  /** Vehicle asset lifecycle (FR-AST-*). */
  readonly vehicle: VehicleRuntime;
  /** The vehicle transform chain, published by the scene and driven by systems. */
  readonly vehicleNodes: VehicleNodes;
  /** The scene camera and feed shape, for mapping webcam pixels into the scene. */
  readonly stage: Stage;
  readonly spawn: SpawnSystem;
  readonly anchor: HologramAnchorSystem;
  readonly selection: SelectionSystem;
  readonly panels: PanelController;
  readonly engine: EngineController;
  readonly wheels: WheelController;
  dispose: () => void;
}

export function createAppServices(): AppServices {
  const disposal = new DisposalRegistry('app');

  /* The probe runs first: every later service assumes its results, and it is cheap and
     synchronous. It creates and immediately releases a WebGL context internally. */
  const capabilities = probeCapabilities();

  const perf = createPerfProbe();
  disposal.addFn(() => {
    perf.reset();
  }, 'perfProbe');

  const metrics = new MetricRegistry();
  const orchestrator = new FrameOrchestrator(perf);
  const environmentClock = new EnvironmentClock();
  const trackingSignals = createTrackingSignals();
  const tracking = new TrackingRuntime(orchestrator, trackingSignals);

  /* The gesture pipeline is registered at startup even though perception attaches later: the
     orchestrator's ordered list, not construction order, decides execution order (ADR-4), and
     `GestureSystem` reads hands through the runtime so it simply sees none until a stream opens. */
  const gestures = new GestureSystem(tracking);
  const intents = new IntentSystem(gestures);

  const vehicle = new VehicleRuntime();
  const vehicleNodes = createVehicleNodes();
  const stage = createStage();
  disposal.addFn(() => {
    vehicle.dispose();
  }, 'vehicleRuntime');

  const spawn = new SpawnSystem(vehicle, vehicleNodes);
  const anchor = new HologramAnchorSystem(tracking, vehicleNodes, gestures, stage, spawn);
  const selection = new SelectionSystem(tracking, vehicle, gestures, stage);
  const panels = new PanelController(vehicle);
  const engine = new EngineController(vehicle, vehicleNodes);
  const wheels = new WheelController(vehicle, engine);

  disposal.addFn(() => {
    spawn.dispose();
  }, 'spawnSystem');
  disposal.addFn(orchestrator.register(spawn), 'spawnSystemFrame');
  disposal.addFn(orchestrator.register(anchor), 'hologramAnchor');
  disposal.addFn(orchestrator.register(selection), 'selectionSystem');
  disposal.addFn(orchestrator.register(panels), 'panelController');
  disposal.addFn(orchestrator.register(engine), 'engineController');
  disposal.addFn(orchestrator.register(wheels), 'wheelController');

  const audio = new AudioSystem(spawn, engine, vehicleNodes, stage);
  disposal.addFn(() => {
    audio.dispose();
  }, 'audioSystem');
  disposal.addFn(orchestrator.register(audio), 'audioSystemFrame');

  disposal.addFn(
    intents.subscribe(createIntentDispatcher({ spawn, anchor, panels, engine, wheels, selection })),
    'intentDispatcher',
  );
  disposal.addFn(
    metrics.register(
      createVehicleMetricProvider(vehicle, spawn, panels, engine, wheels, selection),
    ),
    'vehicleMetrics',
  );

  /* The shared hologram clock: `uTime` drives scanlines and shimmer, and must advance on the
     same clock as everything else (ADR-8). */
  disposal.addFn(
    vehicle.onReady((rig) => {
      environmentClock.add(rig.uniforms.uTime);
    }),
    'hologramClock',
  );

  /* Systems with no renderer dependency are registered here so they exist from the first frame
     rather than waiting for the scene to mount. */
  disposal.addFn(orchestrator.register(new QualityController(perf)), 'qualityController');
  disposal.addFn(
    orchestrator.register(new TelemetrySystem(perf, trackingSignals)),
    'telemetrySystem',
  );
  disposal.addFn(orchestrator.register(gestures), 'gestureSystem');
  disposal.addFn(orchestrator.register(intents), 'intentSystem');
  disposal.addFn(
    metrics.register(createGestureMetricProvider(gestures, intents, trackingSignals)),
    'gestureMetrics',
  );
  disposal.addFn(orchestrator.register(environmentClock), 'environmentClock');
  disposal.addFn(() => {
    orchestrator.stop();
  }, 'orchestrator');
  disposal.addFn(() => {
    tracking.dispose();
  }, 'trackingRuntime');

  return {
    perf,
    disposal,
    capabilities,
    metrics,
    orchestrator,
    environmentClock,
    tracking,
    gestures,
    intents,
    vehicle,
    vehicleNodes,
    stage,
    spawn,
    anchor,
    selection,
    panels,
    engine,
    wheels,
    dispose: () => {
      const failures = disposal.dispose();
      for (const failure of failures) {
        console.error(`[HoloGarage] disposal failed for "${failure.label}"`, failure.error);
      }
    },
  };
}

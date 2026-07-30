/**
 * The metric registry behind the developer overlay.
 *
 * ## Why a registry rather than an overlay that reads subsystems directly
 *
 * The overlay must grow: MediaPipe inference latency and sample age arrive in Milestone 6,
 * gesture confidence in Milestone 7, the selected part in Milestone 10, door and wheel state in
 * Milestones 11–13. If the overlay reached into each subsystem, every one of those milestones
 * would edit the overlay — and the overlay would need an import path to layers it must not
 * depend on (`perception/`, `gestures/`).
 *
 * Inverting it costs nothing and removes the problem entirely: a subsystem registers a provider,
 * the overlay renders whatever is registered. Adding a metric never touches the overlay, and the
 * registry itself lives in `utils/` so any layer can publish to it without violating the layer
 * graph.
 *
 * ## Allocation
 *
 * Providers allocate freely. This is deliberate and is *not* a violation of NFR-PRF-2: the
 * registry is collected at the overlay's refresh rate (a few times a second), never from the
 * frame loop, and the whole subsystem is compiled out of production builds. Optimising it would
 * trade real clarity for no measurable gain.
 */

export type MetricStatus = 'ok' | 'warning' | 'failure' | 'neutral';

export interface Metric {
  readonly id: string;
  readonly label: string;
  /** Pre-formatted for display. Providers own their own units and precision. */
  readonly value: string;
  readonly status: MetricStatus;
  /** Secondary line — a budget target, a source note, a reason for a status. */
  readonly detail?: string;
}

export interface MetricGroup {
  readonly id: string;
  readonly label: string;
  readonly order: number;
  readonly metrics: readonly Metric[];
}

export interface MetricProvider {
  readonly id: string;
  readonly label: string;
  /** Display order. Lower sorts first. Leave gaps so later milestones can insert between. */
  readonly order: number;
  collect(): readonly Metric[];
}

/**
 * Ordering slots. Gaps are intentional — Milestone 6 inserts tracking at 20 without renumbering
 * anything, which is the property that makes this extensible rather than merely configurable.
 */
export const MetricOrder = {
  Render: 10,
  Tracking: 20,
  Gestures: 30,
  Interaction: 40,
  Quality: 50,
  Budgets: 60,
} as const;

export class MetricRegistry {
  readonly #providers = new Map<string, MetricProvider>();

  /** Registers a provider and returns its unregister function, for effect cleanup. */
  register(provider: MetricProvider): () => void {
    if (this.#providers.has(provider.id)) {
      throw new Error(`Metric provider "${provider.id}" is already registered.`);
    }
    this.#providers.set(provider.id, provider);
    return () => {
      this.#providers.delete(provider.id);
    };
  }

  get size(): number {
    return this.#providers.size;
  }

  collect(): readonly MetricGroup[] {
    const groups: MetricGroup[] = [];
    for (const provider of this.#providers.values()) {
      groups.push({
        id: provider.id,
        label: provider.label,
        order: provider.order,
        metrics: provider.collect(),
      });
    }
    return groups.sort((a, b) => a.order - b.order);
  }
}

/* --- Formatting helpers, shared so every provider reads consistently ------------------- */

export function formatMs(value: number, precision = 1): string {
  return `${value.toFixed(precision)} ms`;
}

export function formatCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 10_000) return `${(value / 1000).toFixed(1)}k`;
  return value.toLocaleString('en-US');
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

/**
 * Resource disposal (T-4.13, ARCHITECTURE.md §4.6).
 *
 * Every disposable resource is registered at the moment it is created, and teardown runs in
 * reverse dependency order. Registering at creation rather than remembering to dispose later is
 * what makes B-13 (heap growth) achievable: an unregistered render target is a multi-megabyte
 * leak per context rebuild, and those are found by leak session rather than by inspection.
 */

export interface Disposable {
  dispose(): void;
}

export type DisposeFn = () => void;

export interface DisposalFailure {
  readonly label: string;
  readonly error: unknown;
}

/**
 * LIFO disposal registry.
 *
 * Reverse order matters: a renderer must be disposed after the targets that reference it, a
 * worker terminated before the buffers it writes into are released. Registration order is
 * construction order, so reversing it is the correct teardown order by construction.
 */
export class DisposalRegistry {
  readonly #entries: { label: string; dispose: DisposeFn }[] = [];
  #disposed = false;

  readonly label: string;

  constructor(label = 'root') {
    this.label = label;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get size(): number {
    return this.#entries.length;
  }

  /** Registers a resource and returns it, so registration can wrap construction inline. */
  add<T extends Disposable>(resource: T, label?: string): T {
    this.addFn(() => {
      resource.dispose();
    }, label ?? resource.constructor.name);
    return resource;
  }

  addFn(dispose: DisposeFn, label = 'anonymous'): void {
    if (this.#disposed) {
      throw new Error(
        `DisposalRegistry "${this.label}" is already disposed; cannot register "${label}".`,
      );
    }
    this.#entries.push({ label, dispose });
  }

  /**
   * Creates a nested registry disposed with its parent.
   *
   * Used for resources with a lifetime shorter than the application's — a loaded vehicle, a
   * tracking session — so they can be torn down independently without leaking their parent's
   * registrations.
   */
  createScope(label: string): DisposalRegistry {
    const scope = new DisposalRegistry(label);
    this.addFn(() => {
      scope.dispose();
    }, `scope:${label}`);
    return scope;
  }

  /**
   * Disposes everything in reverse registration order.
   *
   * A failure in one resource must not strand the rest — teardown is exactly when the
   * application is least able to recover, so every entry is attempted and failures are
   * collected and returned rather than thrown. Idempotent: a second call is a no-op.
   */
  dispose(): readonly DisposalFailure[] {
    if (this.#disposed) return [];
    this.#disposed = true;

    const failures: DisposalFailure[] = [];
    for (let i = this.#entries.length - 1; i >= 0; i--) {
      const entry = this.#entries[i]!;
      try {
        entry.dispose();
      } catch (error) {
        failures.push({ label: entry.label, error });
      }
    }
    this.#entries.length = 0;
    return failures;
  }
}

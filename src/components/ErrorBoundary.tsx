import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * Isolation boundary (ARCHITECTURE.md §14.3).
 *
 * The canvas and the HUD are wrapped separately: a crash while rendering HUD text must not
 * take down the scene, and a scene failure must not remove the diagnostics that would explain
 * it. A single boundary around the whole app would lose both properties.
 */

interface Props {
  /** Named so the fallback can say *what* failed rather than "something went wrong". */
  readonly name: string;
  readonly children: ReactNode;
}

interface State {
  readonly error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[HoloGarage] "${this.props.name}" boundary caught an error`, error, info);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;

    return (
      <div className="boundary-fallback" role="alert">
        <h2>{this.props.name} stopped responding</h2>
        <p>{error.message}</p>
      </div>
    );
  }
}

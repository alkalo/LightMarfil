"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
};

type State = {
  error: Error | null;
  /** Fuerza remount limpio de LightMarfilApp al reintentar. */
  retryKey: number;
};

/** Evita que un fallo deje la página en blanco. */
export class LightMarfilErrorBoundary extends Component<Props, State> {
  state: State = { error: null, retryKey: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("LightMarfilErrorBoundary", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div role="alert" className="rounded-xl border-2 border-red-300 bg-red-50 p-6 text-lg text-red-950">
          <p className="font-display text-2xl font-semibold text-red-900">Algo no ha ido bien</p>
          <p className="mt-2">
            La página se ha atascado. Tu foto no se ha perdido: está guardada en este ordenador.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              className="min-h-14 rounded-xl bg-ink px-6 text-lg font-semibold text-paper"
              onClick={() =>
                this.setState((s) => ({
                  error: null,
                  retryKey: s.retryKey + 1,
                }))
              }
            >
              Intentarlo otra vez
            </button>
            <button
              type="button"
              className="min-h-14 rounded-xl border-2 border-ink/30 bg-paper px-6 text-lg font-semibold"
              onClick={() => window.location.reload()}
            >
              Volver a empezar
            </button>
          </div>
        </div>
      );
    }

    return <div key={this.state.retryKey}>{this.props.children}</div>;
  }
}

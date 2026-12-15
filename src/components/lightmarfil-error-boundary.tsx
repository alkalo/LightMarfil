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

/** Evita que un fallo del editor SVG tumbe todo el panel admin. */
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
        <div className="rounded-sm border border-red-300 bg-red-50 p-5 text-sm text-red-950">
          <p className="font-display text-xl text-red-900">
            LightMarfil ha fallado
          </p>
          <p className="mt-2 text-red-900/80">
            {this.state.error.message || "Error inesperado en el editor SVG."}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              className="min-h-11 rounded-sm bg-wood-deep px-4 py-2 text-paper"
              onClick={() =>
                this.setState((s) => ({
                  error: null,
                  retryKey: s.retryKey + 1,
                }))
              }
            >
              Reintentar
            </button>
            <a
              href="/admin/pedidos"
              className="inline-flex min-h-11 items-center rounded-sm border border-line px-4 py-2"
            >
              Volver a pedidos
            </a>
          </div>
        </div>
      );
    }
    return (
      <div key={this.state.retryKey}>{this.props.children}</div>
    );
  }
}

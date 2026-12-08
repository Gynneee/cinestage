import React, { type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface Props {
  children: ReactNode;
  label?: string;
  resetKey?: string;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[CineStage ErrorBoundary${this.props.label ? `:${this.props.label}` : ""}]`, error, info);
  }

  render() {
    if (this.state.error) {
      const msg = this.state.error.message || String(this.state.error);
      const isChunkError = /dynamically imported module|Loading chunk|Failed to fetch/i.test(msg);
      return (
        <div className="flex h-full w-full items-center justify-center bg-bg p-6">
          <div className="card max-w-md border-bad/50 p-6 text-center shadow-xl">
            <AlertTriangle size={28} className="mx-auto mb-2 text-bad" />
            <h2 className="mb-1 text-sm font-semibold text-ink">
              {this.props.label ? `${this.props.label} hit an error` : "Something went wrong"}
            </h2>
            <p className="mb-3 break-words rounded-lg bg-bg p-2.5 font-mono text-[11px] text-bad">{msg}</p>
            {isChunkError && (
              <p className="mb-3 text-xs text-dim">
                The app was updated or the dev server restarted. Reloading the page usually fixes this immediately.
              </p>
            )}
            <div className="flex justify-center gap-2">
              <button className="btn btn-sm" onClick={() => this.setState({ error: null })}>
                <RotateCcw size={13} /> Retry
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
                Reload page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

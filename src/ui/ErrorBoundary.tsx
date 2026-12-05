// Catches a crash while drawing the page, so the person sees what happened and a way back instead of
// a blank page. Pattern from Progressor's ErrorBoundary.
import { Component, type ErrorInfo, type ReactNode } from "react";

interface State {
  error?: Error;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = {};

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("dejafix: the page crashed", error, info.componentStack);
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="placeholder" role="alert">
        <h2>Something went wrong on this page</h2>
        <p>Your runbook is fine: nothing was changed. Reload to carry on.</p>
        <span className="detail">{error.message}</span>
        <button type="button" className="btn" onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}

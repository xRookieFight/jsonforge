import { Component, ErrorInfo, ReactNode, Suspense, lazy } from "react";
import "./code.css";

const LazyCodeEditorView = lazy(() => import("./CodeEditorView"));

interface BoundaryState {
  error: string | null;
  retryKey: number;
}

class CodeEditorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  public state: BoundaryState = { error: null, retryKey: 0 };

  public static getDerivedStateFromError(err: unknown): Partial<BoundaryState> {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("CodePanel failed to load:", error, info);
  }

  public render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="jf-code">
          <div className="jf-code__state">
            <div className="jf-code__state-title">Code editor unavailable</div>
            <div className="jf-code__state-msg">{this.state.error}</div>
            <button
              type="button"
              className="jf-code__state-btn"
              onClick={() => this.setState(s => ({ error: null, retryKey: s.retryKey + 1 }))}
            >
              Retry
            </button>
          </div>
        </div>
      );
    }
    return <div key={this.state.retryKey} style={{ width: "100%", height: "100%" }}>{this.props.children}</div>;
  }
}

/** Lazy loaded VS Code style JSON UI editor panel. */
export function CodePanel() {
  return (
    <CodeEditorBoundary>
      <Suspense
        fallback={
          <div className="jf-code">
            <div className="jf-code__state">Loading code editor...</div>
          </div>
        }
      >
        <LazyCodeEditorView />
      </Suspense>
    </CodeEditorBoundary>
  );
}

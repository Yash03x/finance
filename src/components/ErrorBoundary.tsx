import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

/** Catches render errors on a screen and shows a recovery card instead of a blank page. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    // eslint-disable-next-line no-console
    console.error('Render error:', error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="p-4 sm:p-6">
          <div className="card max-w-lg p-5">
            <h2 className="text-base font-semibold text-neg-deep dark:text-neg">Something went wrong on this screen</h2>
            <p className="mt-2 text-sm text-ink-l2 dark:text-ink-2">
              Your data is safe — this is just a display error. Try again, or reload.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-ctl bg-surface-l3 p-2 text-xs text-ink-l2 dark:bg-surface-2 dark:text-ink-2">
              {this.state.error.message}
            </pre>
            <div className="mt-4 flex gap-2">
              <button className="btn-primary" onClick={() => this.setState({ error: null })}>
                Try again
              </button>
              <button className="btn-ghost" onClick={() => window.location.reload()}>
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

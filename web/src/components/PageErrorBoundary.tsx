// Keeps a rendering bug in one page from blanking the whole app: the page
// says what went wrong and the rest (top bar, other pages) keeps working. A
// page whose code could not be fetched is usually one an update replaced
// while the tab was open (1.106.0): it says the new version is ready instead.
// A page that could not be shown goes to Settings › System › Problems
// (1.185.0), cleaned by the server.
import { Component, type ErrorInfo, type ReactNode, useEffect } from "react";

import { checkForNewVersion, isLoadFailure, reloadApp, useNewVersion } from "../newVersion";
import { reportProblem } from "../problems";

type State = { error: Error | null };

export class PageErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("page failed to show", error);
    reportProblem("page_crash", error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    if (isLoadFailure(this.state.error)) return <PageNotLoaded />;
    return (
      <main>
        <section className="panel" role="alert">
          <h3>This page could not be shown</h3>
          <p className="muted">Something on it is in a shape the page did not expect. The record itself is safe.</p>
          <p className="small"><code>{this.state.error.message}</code></p>
          <button type="button" onClick={reloadApp}>Reload</button>
        </section>
      </main>
    );
  }
}

/** A page whose code did not arrive: the server's version says whether an update took it away. */
function PageNotLoaded() {
  const version = useNewVersion();
  useEffect(() => { void checkForNewVersion(); }, []);
  return (
    <main>
      <section className="panel" role="alert">
        {version ? <>
          <h3>HyPlug {version} is ready: reload to open this page</h3>
          <p className="muted">HyPlug was updated while this tab was open, and this page now comes with the new version.
            Save what you are working on first. The record itself is safe.</p>
        </> : <>
          <h3>This page could not be loaded</h3>
          <p className="muted">The connection may have dropped, or HyPlug was just updated. Reload to try again. The record itself is safe.</p>
        </>}
        <button type="button" onClick={reloadApp}>Reload</button>
      </section>
    </main>
  );
}

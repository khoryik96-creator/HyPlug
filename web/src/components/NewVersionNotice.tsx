// A notice across the app when the server has a newer HyPlug than this tab
// (an update while it was open): Reload brings it in, once the person has
// saved what they are working on. It never reloads by itself. The tab asks
// every few minutes while it is in view, and on coming back to it.
import { useEffect, useState } from "react";

import { checkForNewVersion, reloadApp, useNewVersion } from "../newVersion";

/** How often a tab in view asks the server which version it has (ms). */
export const VERSION_CHECK_MS = 5 * 60_000;
/** Coming back to the tab asks at most this often (ms): not with every click between windows. */
const BACK_CHECK_MS = 60_000;

/** Asks the server's version on opening, every few minutes in view, and on coming back to the tab. */
function useVersionChecks() {
  useEffect(() => {
    let last = -Infinity;
    const ask = (unless: number) => {
      if (document.visibilityState === "hidden" || Date.now() - last < unless) return;
      last = Date.now();
      void checkForNewVersion();
    };
    ask(0);
    const every = setInterval(() => { ask(0); }, VERSION_CHECK_MS);
    const back = () => { ask(BACK_CHECK_MS); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, []);
}

export function NewVersionNotice() {
  useVersionChecks();
  const version = useNewVersion();
  const [later, setLater] = useState<string | null>(null); // the version put off, in this tab
  if (!version || version === later) return null;
  return (
    <div className="ai-notice new-version-notice" role="status">
      <div>
        <strong>HyPlug {version} is ready: reload to use it.</strong>{" "}
        Save what you are working on first.
      </div>
      <div className="new-version-actions">
        <button type="button" className="primary" onClick={reloadApp}>Reload</button>
        <button type="button" className="link" onClick={() => { setLater(version); }}>Later</button>
      </div>
    </div>
  );
}

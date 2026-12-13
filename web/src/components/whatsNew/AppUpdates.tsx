// What the app says about HyPlug's updates: the version running beside
// HyPlug's name in the top bar, with What's new beside it; and above the page,
// a newer version ready to reload (NewVersionNotice) and, after an update,
// what changed since the person last looked (WhatsNewPanel).
import { NewVersionNotice } from "../NewVersionNotice";
import { WhatsNewLink, WhatsNewPanel } from "./WhatsNew";

/** In the top bar, after HyPlug's name. */
export function AppVersion() {
  return (
    <>
      <span className="app-version" title="HyPlug version">v{__APP_VERSION__}</span>
      <WhatsNewLink />
    </>
  );
}

/** Above the page, under the top bar. */
export function UpdateNotices() {
  return (
    <>
      <NewVersionNotice />
      <WhatsNewPanel />
    </>
  );
}

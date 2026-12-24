// Settings › LinkedIn companion: the browser extension that reads LinkedIn in
// the recruiter's own browser, from the Chrome Web Store (or a download loaded
// by hand), and how to install and connect it.
import { useState } from "react";

import { companionAtLeast, companionCall, useCompanion } from "../companion";
import { companionCan } from "../components/linkedinCompany";
import { CompanionActions } from "./CompanionActions";
import "./companionPage.css";

export const COMPANION_DOWNLOAD = "/linkedin-companion.zip";
/** The companion on the Chrome Web Store (unlisted: found by this link; docs/playbooks/chrome-web-store.md). */
export const COMPANION_STORE_URL = "https://chromewebstore.google.com/detail/hdpdlaacbimdiahppddhdeidfnjdmdil";
/** Whether Google approved and published it (it is, unlisted, since 1.102.1): until then its page was not found, so the download came first. */
export const COMPANION_STORE_LIVE = true;
/** Its name there, as Chrome lists it (web/companionStore.ts). */
export const COMPANION_STORE_NAME = "HyPlug Companion for LinkedIn";
/** The version built with this HyPlug (companionZip.ts). */
export const COMPANION_LATEST = __COMPANION_VERSION__;
/** From this version the companion updates itself (its Update page). */
const SELF_UPDATING = "1.4.0";

/**
 * latest: the version to offer; storeLive: whether the store's page is published (tests choose both);
 * canManage: an owner or admin, who may turn its actions off for the agency (1.187.0).
 */
export function Companion({ latest = COMPANION_LATEST, storeLive = COMPANION_STORE_LIVE, canManage = false }:
  { latest?: string; storeLive?: boolean; canManage?: boolean }) {
  const companion = useCompanion();
  const [opened, setOpened] = useState<string | null>(null);
  const v = companion.version ?? "?";
  // From the Chrome Web Store, Chrome updates it by itself: never offered an update here.
  const behind = companion.ready === true && companion.store !== true && !companionAtLeast(companion.version, latest);
  const selfUpdating = companionAtLeast(companion.version, SELF_UPDATING);
  const fromStore = companion.store === true;
  const byHand = companion.ready === true && !fromStore; // a companion loaded from a folder is connected
  const status = companion.ready === null ? { tone: "muted", text: "Checking this browser…" }
    : !companion.ready ? { tone: "warning", text: "Not connected in this browser yet." }
      : companion.twice === true ? { tone: "warning", text: "Two companions are installed in this browser: remove the one loaded from a folder (chrome://extensions › Remove). The Chrome Web Store's keeps working." }
      : fromStore ? { tone: "ok", text: `Connected in this browser (version ${v}, from the Chrome Web Store, which keeps it up to date).` }
      : !behind ? { tone: "ok", text: `Connected in this browser (version ${v}).` }
        : selfUpdating ? { tone: "warning", text: `Connected (version ${v}). Version ${latest} is ready: update it here.` }
          : { tone: "warning", text: `Connected, but version ${v} is ${companionCan(companion.version) ? "out of date" : "old"}: download it again and reload it (step 6 of loading it by hand) once more; from ${SELF_UPDATING} it updates itself.` };
  const update = () => {
    setOpened(null);
    companionCall<boolean>("openUpdater", {}, 10_000).then(
      () => { setOpened("The companion's update page opened in a new tab: click Update there."); },
      (e: unknown) => { setOpened(e instanceof Error ? e.message : "The companion did not answer."); },
    );
  };
  // Until the store publishes it, the download is the way in (its page is not found before then).
  const storeFirst = storeLive && !fromStore;
  return (
    <main className="companion-page">
      <h2>LinkedIn companion</h2>
      <p className="muted">
        A small add-on for Chrome or Edge. It reads LinkedIn in your own browser, with your own LinkedIn sign-in, to check
        whether contacts still work at a company, to fill a new company in from its LinkedIn page and to save a profile as
        LinkedIn&apos;s PDF for import. It also gives Record call two shortcuts for WhatsApp calls. HyPlug&apos;s server
        never reads LinkedIn, and the companion sends no messages.
      </p>
      <section className="panel companion-card" aria-label="Install">
        <p className={`companion-status ${status.tone}`} role="status">{status.text}</p>
        {behind && selfUpdating && <button type="button" className="pill-btn primary" onClick={update}>⟳ Update the companion</button>}
        {opened && <p className="muted small" role="status">{opened}</p>}
        {storeFirst && <>
          {/* One primary action: a companion loaded by hand updates here; the store's is the other way. */}
          <a className={`pill-btn companion-download${byHand ? "" : " primary"}`} href={COMPANION_STORE_URL} target="_blank" rel="noreferrer">
            Add to Chrome
          </a>
          <span className="muted small">
            From the Chrome Web Store: one click, and Chrome keeps it up to date. Each person adds it once in their own browser.
            {byHand && " After adding it, remove the one loaded by hand."}
          </span>
        </>}
        {!storeLive && !fromStore && <>
          <Download primary={!byHand} />
          <span className="muted small">Coming to the Chrome Web Store: Google is reviewing it. Once it is approved, it installs here in one click and Chrome keeps it up to date.</span>
        </>}
      </section>
      <section className="panel" aria-labelledby="companion-steps">
        <h3 id="companion-steps">{fromStore ? "Using it" : "Install it (about a minute)"}</h3>
        {fromStore && <p className="muted small">Installed from the Chrome Web Store, which keeps it up to date: nothing to download or update here.</p>}
        {storeFirst && <ol className="companion-steps">
          <li><strong>Add to Chrome</strong> above opens its page on the Chrome Web Store: click <strong>Add to Chrome</strong> there, then <strong>Add extension</strong>. (In Edge, allow extensions from other stores when it asks.)</li>
          <li>Click the puzzle-piece icon beside the address bar and <strong>pin</strong> {COMPANION_STORE_NAME}, so its icon stays in view.</li>
          <li>Signed in to LinkedIn in this browser, come back to this HyPlug tab. On hyplug.co the companion connects by itself (from version 1.22.0): the status above turns to “Connected”. If it does not, click the companion&apos;s icon and <strong>Connect this HyPlug</strong>; allow it when the browser asks.</li>
        </ol>}
        {storeFirst && <details className="companion-by-hand" open={behind && !selfUpdating}>
          <summary>Or load it by hand from the download</summary>
          <p><Download primary={false} /> <span className="muted small">A companion loaded this way gets its updates from HyPlug; remove it once you add the store&apos;s.</span></p>
          <HandSteps />
        </details>}
        {!storeLive && !fromStore && <HandSteps />}
        <p className="muted small">Once connected: on a company&apos;s contacts, <em>Check employment on LinkedIn</em>; a company or contact with its LinkedIn page fills in by itself, or <em>Update from LinkedIn</em> when editing one; in Import, paste a profile&apos;s link and <em>Get PDF</em>.</p>
        <p className="muted small" data-testid="companion-beside">
          Docked (from 1.14.0): click the companion&apos;s icon, then <strong>Dock</strong> (<em>Open beside the page</em> before 1.16.1). It stays
          docked in Chrome&apos;s side panel next to every tab in that window, saying whether HyPlug is open and signed in, and
          which LinkedIn profile you have open. <strong>Undock</strong> in the panel closes it; Chrome chooses its side
          (Settings › Appearance › Side panel). From the Chrome Web Store it arrives by itself; a companion loaded from a
          folder is updated to 1.14.0 by hand once, as it asks for the side panel.
        </p>
        <p className="muted small" data-testid="companion-add">
          Add to HyPlug (from 1.15.0): on someone&apos;s LinkedIn profile, click <strong>Add to HyPlug</strong> in the side
          panel. With HyPlug open and signed in, their profile is saved as LinkedIn&apos;s own PDF and imported as a candidate,
          read like any CV, with Source LinkedIn and their profile&apos;s link; someone already in HyPlug is not added again.
        </p>
        <p className="muted small">
          Recording a call (from 1.9.0), with a candidate&apos;s notes or call open in HyPlug: <kbd>Ctrl+Shift+8</kbd> on the
          WhatsApp Web tab records it at once; <kbd>Ctrl+Shift+9</kbd>, even with the WhatsApp app in front, opens the share
          window here (pick the screen, tick <em>Share system audio</em>, Share). Press it again to end the call. To change the
          keys, open <code>chrome://extensions/shortcuts</code> (in Edge, <code>edge://extensions/shortcuts</code>).
        </p>
        <p className="muted small" data-testid="companion-connect">
          Connect + note (from 1.16.0): on someone&apos;s LinkedIn profile, write or pick a saved note in the side panel and click
          <strong> Connect + fill note</strong>; you press Send on LinkedIn unless you turn on Auto-send. Under <strong>Limits</strong> you
          set how many a day, in 7 days and the seconds between them, any number you like (20, 80 and 60 to start). It never
          invites anyone twice and stops for the day when LinkedIn says to. LinkedIn may still restrict an account that sends many
          invitations.
        </p>
        <p className="muted small" data-testid="companion-jobs">
          LinkedIn jobs (from 1.17.0): in Leads › Job leads, <strong>Find on LinkedIn</strong> reads a LinkedIn job search in a
          tab of this browser, page by page, and you save only the jobs you pick. On a LinkedIn job ad, <strong>Save this job
          ad</strong> in the side panel saves it to Leads in one click.
        </p>
        <p className="muted small" data-testid="companion-sturdy">
          Kept working (from 1.21.0): where things are on LinkedIn&apos;s pages comes from this HyPlug server, so when LinkedIn
          changes a page, updating the server fixes every companion; from 1.26.0 HyPlug also finds a fix by itself, checks it on
          pages that worked and undoes it if it does not help. Add to HyPlug can also put the person straight onto one of your
          open jobs: choose it under <strong>Put on a job</strong> before you click.
        </p>
      </section>
      {canManage && <CompanionActions />}
    </main>
  );
}

/** primary: the page's one main action (not beside Update the companion, or under Add to Chrome). */
function Download({ primary }: { primary: boolean }) {
  return (
    <a className={`pill-btn companion-download${primary ? " primary" : ""}`} href={COMPANION_DOWNLOAD} download="hiringplug-linkedin-companion.zip">
      ⬇ Download the companion
    </a>
  );
}

/** Loading the download by hand, and updating it. */
function HandSteps() {
  return (
    <ol className="companion-steps">
      <li><strong>Unzip</strong> the download (a small .zip file, about 35 KB: double-click it). Keep the <code>hiringplug-linkedin-companion</code> folder somewhere it can stay, e.g. Documents: the browser runs it from there.</li>
      <li>In Chrome open <code>chrome://extensions</code> (in Edge, <code>edge://extensions</code>) in the address bar.</li>
      <li>Turn on <strong>Developer mode</strong> (top right in Chrome, left side in Edge), then click <strong>Load unpacked</strong> and choose the unzipped folder.</li>
      <li>Click the puzzle-piece icon beside the address bar and <strong>pin</strong> HiringPlug LinkedIn Companion (its name in the browser&apos;s list, for now; later versions say HyPlug LinkedIn Companion), so its icon stays in view.</li>
      <li>Sign in to LinkedIn in this browser. Then come back to this HyPlug tab, click the companion&apos;s icon and <strong>Connect this HyPlug</strong> (<strong>Connect this HiringPlug</strong> on an older companion); allow it when the browser asks. The status above turns to “Connected”.</li>
      <li>To <strong>update</strong> it later: <strong>Update the companion</strong> here (it shows when a newer version is ready), or <em>Check for an update</em> under the companion&apos;s icon. The first time, choose the companion&apos;s folder and allow editing it; after that it is one click, and it restarts by itself. (A companion older than {SELF_UPDATING}: download it again, replace the folder&apos;s contents and click ↻ on its card in the extensions page, this last time. The same when an update asks for more access, as 1.8.0 does to save LinkedIn&apos;s PDF, 1.9.0 to hear a call and 1.14.0 to Dock: the browser then shows what it asks for.)</li>
    </ol>
  );
}

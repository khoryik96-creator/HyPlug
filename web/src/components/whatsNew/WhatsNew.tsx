// What's new in HyPlug: after an update, a small panel above the page lists
// what changed since the person last looked (each with its version); "Got
// it" closes it until the next update. "What's new" beside the version
// number in the top bar opens the whole list. Neither ever stands in the way:
// the panel is closed with one click, and opening the list counts as seen.
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { CloseIcon, IconButton } from "../ActionIcons";
import type { WhatsNewEntry } from "./entries";
import { useWhatsNew, WHATS_NEW } from "./useWhatsNew";
import "./whats-new.css";

/** The most entries the panel lists; the rest are in the full list. */
export const PANEL_ENTRIES = 3;

type Props = { entries?: readonly WhatsNewEntry[]; running?: string };

function Entry({ entry, fresh = false }: { entry: WhatsNewEntry; fresh?: boolean }) {
  return (
    <li className="whats-new-entry">
      <span className="whats-new-when">
        <span className="whats-new-version">{entry.version}</span>
        {fresh && <span className="whats-new-fresh">New to you</span>}
      </span>
      <div>{entry.lines.map((line) => <p key={line}>{line}</p>)}</div>
    </li>
  );
}

/** The whole list, newest first, in a window over the page; those new to the person marked. */
export function WhatsNewList({ entries, running, fresh, onClose }: { entries: readonly WhatsNewEntry[]; running: string; fresh: readonly string[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current, opener = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      // Back where it was opened. See all goes with the panel it was in (it counts as seen),
      // so then to What's new in the top bar, where the list is opened again.
      const back = opener instanceof HTMLElement && opener.isConnected ? opener : document.querySelector<HTMLElement>(".whats-new-link");
      back?.focus();
    };
  }, []);
  return createPortal(
    <dialog ref={dialog} className="panel whats-new-list" aria-labelledby="whats-new-list-title" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="row spread">
        <h2 id="whats-new-list-title">What's new in HyPlug</h2>
        <IconButton label="Close" icon={<CloseIcon />} onClick={onClose} />
      </div>
      <p className="muted small whats-new-intro">You are on version {running}. The newest changes are at the top.</p>
      <ul className="whats-new-entries">
        {entries.map((e) => <Entry key={e.version} entry={e} fresh={fresh.includes(e.version)} />)}
      </ul>
    </dialog>,
    document.body,
  );
}

/** Beside the version number in the top bar: opens the whole list (and counts it seen). */
export function WhatsNewLink({ entries = WHATS_NEW, running = __APP_VERSION__ }: Props) {
  const { unseen, markSeen } = useWhatsNew(entries, running);
  const [open, setOpen] = useState<string[] | null>(null); // the versions new when it was opened
  return (
    <>
      <button type="button" className="whats-new-link" aria-haspopup="dialog"
        onClick={() => { setOpen(unseen.map((e) => e.version)); markSeen(); }}>
        What's new
      </button>
      {open && <WhatsNewList entries={entries} running={running} fresh={open} onClose={() => { setOpen(null); }} />}
    </>
  );
}

/** Above the page after an update: what changed since the person last looked. */
export function WhatsNewPanel({ entries = WHATS_NEW, running = __APP_VERSION__ }: Props) {
  const { unseen, markSeen } = useWhatsNew(entries, running);
  const [open, setOpen] = useState<string[] | null>(null);
  const more = unseen.length - PANEL_ENTRIES;
  return (
    <>
      {unseen.length > 0 && (
        <section className="whats-new-panel" aria-labelledby="whats-new-panel-title">
          <div className="whats-new-body">
            <h2 id="whats-new-panel-title">What's new in HyPlug</h2>
            <ul className="whats-new-entries">
              {unseen.slice(0, PANEL_ENTRIES).map((e) => <Entry key={e.version} entry={e} />)}
            </ul>
            {more > 0 && <p className="small whats-new-more">And {more} more {more === 1 ? "update" : "updates"} since you last looked, in See all.</p>}
          </div>
          <div className="whats-new-actions">
            <button type="button" className="link" aria-haspopup="dialog" onClick={() => { setOpen(unseen.map((e) => e.version)); markSeen(); }}>See all</button>
            <button type="button" className="primary" onClick={markSeen}>Got it</button>
          </div>
        </section>
      )}
      {open && <WhatsNewList entries={entries} running={running} fresh={open} onClose={() => { setOpen(null); }} />}
    </>
  );
}

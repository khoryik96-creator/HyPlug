// A click on the Outlook icon in the top bar (or opening the mail dock) asks
// for new mail: the mailbox, opened by that click or already open, asks
// Outlook to sync now, as its Refresh does. Only when sync is on and
// connected (the same request would turn it on) and none is already running.
// One click, one refresh: the first mailbox on screen to take it.
import { useEffect, useState } from "react";

const EVENT = "hyplug:inbox-refresh";
/** How long a click waits for a mailbox to show and take it. */
export const ASK_KEPT_MS = 10_000;
let askedAt = 0; // when the click not yet taken was made (0: none)

/** The Outlook icon, or the mail dock opening: the mailbox refreshes. */
export function askInboxRefresh() {
  askedAt = Date.now();
  window.dispatchEvent(new Event(EVENT));
}

/** Takes the click: true for the first mailbox only, and only while it is fresh. */
function take(): boolean {
  const fresh = askedAt > 0 && Date.now() - askedAt < ASK_KEPT_MS;
  askedAt = 0;
  return fresh;
}

/**
 * Whether a refresh is wanted now (asked before this mailbox showed, or
 * since), and take() once it can be done: true when this mailbox is the one
 * to refresh. A mailbox on a page kept behind another (hidden) never asks.
 */
export function useInboxRefreshAsked(hidden: boolean): { wanted: boolean; take: () => boolean } {
  const [wanted, setWanted] = useState(() => askedAt > 0);
  useEffect(() => {
    const ask = () => { setWanted(true); };
    window.addEventListener(EVENT, ask);
    return () => { window.removeEventListener(EVENT, ask); };
  }, []);
  return { wanted: wanted && !hidden, take: () => { setWanted(false); return take(); } };
}

// A click on the Outlook icon in the top bar (or opening the mail dock) asks
// for new mail: the mailbox, opened by that click or already open, asks
// Outlook to sync now, as its Refresh does. Only when sync is on (the same
// request would turn it on) and none is already running.
import { useEffect, useState } from "react";

const EVENT = "hyplug:inbox-refresh";
let asked = false; // clicked before the mailbox was on screen

/** The Outlook icon, or the mail dock opening: the mailbox refreshes. */
export function askInboxRefresh() {
  asked = true;
  window.dispatchEvent(new Event(EVENT));
}

/** Whether a refresh is wanted now (asked before this mailbox showed, or since), and done() once it is handled. */
export function useInboxRefreshAsked(): { wanted: boolean; done: () => void } {
  const [wanted, setWanted] = useState(() => asked);
  useEffect(() => {
    const ask = () => { setWanted(true); };
    window.addEventListener(EVENT, ask);
    return () => { window.removeEventListener(EVENT, ask); };
  }, []);
  return { wanted, done: () => { asked = false; setWanted(false); } };
}

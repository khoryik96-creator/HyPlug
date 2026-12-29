// A record's page opens on the section you last had open on it (Find HR, Jobs,
// Activity…), for as long as this browser tab is open, not always on Details:
// going back to a company finds it as you left it (1.204.0). A section named
// in the address (?tab=activity, from the bell) still wins,
// and is the one remembered (1.204.1), also when the record is open already
// (1.299.0: Bola's link to a client's terms, "Open in CV and files" on a note).
import { useCallback, useEffect, useReducer, useState } from "react";

const KEY = "hp.section:";

function recall(record: string): string | null {
  try { return sessionStorage.getItem(KEY + record); } catch { return null; } // storage blocked: no memory
}

function remember(record: string, tab: string) {
  try { sessionStorage.setItem(KEY + record, tab); } catch { /* storage blocked or full: no memory */ }
}

/** The section shown on a record ("company:comp_…"): the one named in the address (the
 *  page reads ?tab= itself), else the one last chosen there, else fallback. One the page no
 *  longer shows (this user may not see it) gives way to its first (SectionTabs). */
export function useRememberedSection<T extends string>(record: string, fromAddress: T | null, fallback: T): [T, (tab: T) => void] {
  const [tab, setTab] = useState<T>(() => fromAddress ?? (recall(record) as T | null) ?? fallback);
  // A link to this record pressed with its page open: the page is drawn again, and with it reads the address.
  const [links, pressed] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const id = record.slice(record.indexOf(":") + 1);
    const given = () => { if (window.location.hash.includes(id)) pressed(); };
    window.addEventListener("hashchange", given);
    return () => { window.removeEventListener("hashchange", given); };
  }, [record]);
  const [followed, setFollowed] = useState(links);
  if (followed !== links) {
    setFollowed(links);
    if (fromAddress) setTab(fromAddress);
  }
  // The one the address opened is the one last open there too: going back without it finds it (1.204.1).
  useEffect(() => { if (fromAddress) remember(record, fromAddress); }, [record, fromAddress, links]);
  const choose = useCallback((next: T) => { setTab(next); remember(record, next); }, [record]);
  return [tab, choose];
}

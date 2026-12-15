// A record's page opens on the section you last had open on it (Find HR, Jobs,
// Activity…), for as long as this browser tab is open, not always on Details:
// going back to a company finds it as you left it (1.204.0). A section named
// in the address (?tab=activity, from the bell or a call just saved) still wins,
// and is the one remembered (1.204.1).
import { useCallback, useEffect, useState } from "react";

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
  // The one the address opened is the one last open there too: going back without it finds it (1.204.1).
  useEffect(() => { if (fromAddress) remember(record, fromAddress); }, [record, fromAddress]);
  const choose = useCallback((next: T) => { setTab(next); remember(record, next); }, [record]);
  return [tab, choose];
}

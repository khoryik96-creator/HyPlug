// What a list page keeps for what is open beside its list, in both of its
// looks: the one asked for from the table, those read, the notes typed and not
// saved, and whoever has something else typed and not saved.
import { useCallback, useState } from "react";

import type { Drafts } from "./NoteBoxes";

export type Kept<T> = ReturnType<typeof useKept<T>>;

export function useKept<T>() {
  const [first, setFirst] = useState<T | null>(null);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const markSeen = useCallback((id: string) => { setSeen((s) => (s.has(id) ? s : new Set(s).add(id))); }, []);
  const [drafts, setDrafts] = useState<Drafts>(new Map());
  const markDraft = useCallback((id: string, name: string, typed: boolean) => {
    setDrafts((cur) => {
      if (cur.has(id) === typed) return cur;
      const next = new Map(cur);
      if (typed) next.set(id, name); else next.delete(id);
      return next;
    });
  }, []);
  const [held, setHeld] = useState<T | null>(null);
  return {
    /** Asked for from the table: open first. */
    first, setFirst,
    /** Those read since the page opened. */
    seen, markSeen,
    drafts, markDraft,
    /** Has something else typed beside the list and not saved (a note being changed): stays open. */
    held, setHeld,
    /** Something typed is not saved: what is beside the list stays, also while the table is shown. */
    unsaved: drafts.size > 0 || held !== null,
  };
}

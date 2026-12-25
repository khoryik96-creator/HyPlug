// Ticking records of the Waiting list to make live, leave out or put back together:
// one by one across pages, or all that match the search and filters shown
// (the server finds those itself, so 80,000 are never sent as ids).
import { useState } from "react";

import type { View } from "./waitingQuery";

/** One request takes at most this many ids. */
export const MAX_TICKED = 500;

export interface Ticks { ids: ReadonlySet<string>; all: boolean }
const NONE: Ticks = { ids: new Set(), all: false };

/** The ticks of one kind's list. `page`: the ids of the page shown. */
export function useTicks(page: string[]) {
  const [ticks, setTicks] = useState(NONE);
  const { ids, all } = ticks;
  const ticked = page.filter((id) => all || ids.has(id)).length;
  return {
    ids, all, has: (id: string) => all || ids.has(id),
    any: all || ids.size > 0,
    /** The page's own box: every row of it ticked, or some. */
    page: { all: page.length > 0 && ticked === page.length, some: ticked > 0 && ticked < page.length },
    tick: (of: string[], on: boolean) => {
      if (all) { // one unticked of all that match: the rest of its page stays, by their ids
        setTicks({ ids: new Set(page.filter((id) => !of.includes(id))), all: false });
        return;
      }
      const next = new Set(ids);
      for (const id of of) {
        if (!on) next.delete(id);
        else if (next.size < MAX_TICKED) next.add(id);
      }
      setTicks({ ids: next, all: false });
    },
    tickAll: () => { setTicks({ ids: new Set(), all: true }); },
    clear: () => { setTicks(NONE); },
  };
}
export type Selection = ReturnType<typeof useTicks>;

/** What is ticked and what can be done with it, over the list once anything is ticked. */
export function SelectionBar({ selection, matched, view, busy, onAct, onMakeLive }: {
  selection: Selection; matched: number; view: View; busy: boolean; onAct: () => void; onMakeLive: () => void;
}) {
  const n = selection.ids.size;
  const off = busy || (selection.all && matched === 0);
  if (!selection.any) return null;
  return (
    <div className="pick-bar dark jobadder-waiting-picked" role="group" aria-label="Ticked">
      <strong role="status">{selection.all ? `All ${matched} that match are selected` : `${n} selected`}</strong>
      {view === "waiting" && <button type="button" className="primary" disabled={off} onClick={onMakeLive}>Make live</button>}
      <button type="button" disabled={off} onClick={onAct}>{view === "left_out" ? "Put back" : "Leave out"}</button>
      {!selection.all && n >= MAX_TICKED && <span className="pick-warning small" role="alert">At most {MAX_TICKED} can be ticked one by one. Use Select all that match.</span>}
      <span className="pick-end">
        {!selection.all && matched > n && <button type="button" className="pick-all" onClick={selection.tickAll}>Select all {matched} that match</button>}
        <button type="button" onClick={selection.clear}>Clear</button>
      </span>
    </div>
  );
}

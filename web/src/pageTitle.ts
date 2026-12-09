// The browser tab's title (1.122.0): what is open, then HyPlug, so a row of
// tabs tells them apart: "Siti Aminah · HyPlug", "Finance Manager · HyPlug",
// "Candidates · HyPlug". Three parts feed it, each set by its own owner:
//   - the section open (App: its menu's name, e.g. Candidates, Team),
//   - the record open (its page: a candidate's, contact's or company's name,
//     a job's title), shown instead of the section while that page is shown
//     (a page kept open behind another never sets it),
//   - the bell's CV import counts in front, one number as CV Studio's tab
//     has, "(3)": importing, and imported or failed not yet looked at
//     (CvImportsInBell); the tab's icon shows which (tabIcon.ts).
import { useEffect } from "react";

import { usePageHidden } from "./components/keptPages";
import { setTabIcon } from "./tabIcon";

export type TitleCounts = { importing: number; done: number; failed: number };

let section = "";
let record = "";
let counts: TitleCounts = { importing: 0, done: 0, failed: 0 };

/** A title with the counts in front as one number: "(4) HyPlug" (none when all are 0); a count it had ("(4) " or the older "(1… 2✓ 1✗) ") is replaced. */
export function titleWithCounts(title: string, c: TitleCounts): string {
  return countPrefix(c) + title.replace(/^\((\d+|[^)]*[…✓✗][^)]*)\) /, "");
}

/** The counts as one number in front, "(4) ", or nothing when all are 0. */
function countPrefix(c: TitleCounts): string {
  const n = c.importing + c.done + c.failed;
  return n > 0 ? `(${String(n)}) ` : "";
}

/** The title as the parts stand: [counts] [record, else section ·] HyPlug. The record's
 * name is kept whole, a "(2) " it starts with too (it holds no count to replace). */
export function composeTitle(): string {
  const what = record || section;
  return countPrefix(counts) + (what ? `${what} · HyPlug` : "HyPlug");
}

const apply = () => { document.title = composeTitle(); };

/** The section open (App). */
export function setSectionTitle(name: string) {
  section = name;
  apply();
}

/** Names the section open (App puts it beside the pages). */
export function SectionTitle({ name }: { name: string }) {
  useEffect(() => {
    setSectionTitle(name);
    return () => { setSectionTitle(""); }; // signed out: just HyPlug
  }, [name]);
  return null;
}

/** The bell's CV import counts: in the title, and as the tab's icon. */
export function setTitleCounts(c: TitleCounts) {
  counts = c;
  apply();
  setTabIcon(c);
}

/** Names the record a page shows (none while it loads), while that page is the one shown. */
export function usePageTitle(name: string | null | undefined) {
  const hidden = usePageHidden();
  useEffect(() => {
    const named = name?.trim();
    if (hidden || !named) return undefined;
    record = named;
    apply();
    return () => {
      if (record === named) { record = ""; apply(); } // not one another page set since
    };
  }, [name, hidden]);
}

// The browser tab's title (1.122.0): what is open, then HyPlug, so a row of
// tabs tells them apart: "Siti Aminah · HyPlug", "Finance Manager · HyPlug",
// "Candidates · HyPlug". Three parts feed it, each set by its own owner:
//   - the section open (App: its menu's name, e.g. Candidates, Team),
//   - the record open (its page: a candidate's, contact's or company's name,
//     a job's title), shown instead of the section while that page is shown
//     (a page kept open behind another never sets it),
//   - the bell's CV import counts in front, "(1… 2✓ 1✗)" (CvImportsInBell).
import { useEffect } from "react";

import { usePageHidden } from "./components/keptPages";

export type TitleCounts = { importing: number; done: number; failed: number };

let section = "";
let record = "";
let counts: TitleCounts = { importing: 0, done: 0, failed: 0 };

/** A title with the counts in front: "(1… 2✓ 1✗) HyPlug" (none when all are 0); any counts it had are replaced. */
export function titleWithCounts(title: string, c: TitleCounts): string {
  const bare = title.replace(/^\([^)]*[…✓✗][^)]*\) /, "");
  const parts = [c.importing && `${String(c.importing)}…`, c.done && `${String(c.done)}✓`, c.failed && `${String(c.failed)}✗`].filter(Boolean);
  return parts.length ? `(${parts.join(" ")}) ${bare}` : bare;
}

/** The title as the parts stand: [counts] [record, else section ·] HyPlug. */
export function composeTitle(): string {
  const what = record || section;
  return titleWithCounts(what ? `${what} · HyPlug` : "HyPlug", counts);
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

/** The bell's CV import counts. */
export function setTitleCounts(c: TitleCounts) {
  counts = c;
  apply();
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

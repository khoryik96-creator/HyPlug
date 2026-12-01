// The CVs imported from Outlook, in the notifications bell (they had an icon
// of their own): how they are going lights the bell (orange: importing, red:
// one failed, green: imported) and counts in its number until it is opened;
// the browser tab's title shows the same. Open, the bell lists them first,
// with the candidate each became.
import { useEffect } from "react";

import { CvImportOutcome } from "./ImportCvButton";
import { type CvImportView, stateOf, useCvImports } from "./outlookCvImports";

/** The tab's title with the counts in front: "(1… 2✓ 1✗) HyPlug". */
export function titleWithCounts(title: string, counts: { importing: number; done: number; failed: number }): string {
  const bare = title.replace(/^\([^)]*[…✓✗][^)]*\) /, "");
  const parts = [counts.importing && `${String(counts.importing)}…`, counts.done && `${String(counts.done)}✓`, counts.failed && `${String(counts.failed)}✗`].filter(Boolean);
  return parts.length ? `(${parts.join(" ")}) ${bare}` : bare;
}

/** The person's CV imports (none without userId), and how many are importing, and imported or failed since last looked at. */
export function useCvImportCounts(userId: string | undefined) {
  const views = useCvImports(userId);
  const importing = views.filter((v) => stateOf(v.status) === "importing").length;
  const done = views.filter((v) => !v.seen && stateOf(v.status) === "done").length;
  const failed = views.filter((v) => !v.seen && stateOf(v.status) === "failed").length;
  useEffect(() => {
    document.title = titleWithCounts(document.title, { importing, done, failed });
    // Gone (signed out): the title without the counts.
    return () => { document.title = titleWithCounts(document.title, { importing: 0, done: 0, failed: 0 }); };
  }, [importing, done, failed]);
  return { views, importing, done, failed };
}

const cvs = (n: number) => (n === 1 ? "1 CV" : `${String(n)} CVs`);

/** Said in the bell's label: "1 CV importing, 2 CVs imported, 1 CV failed to import". */
export function cvImportsSaid({ importing, done, failed }: { importing: number; done: number; failed: number }): string {
  return [importing && `${cvs(importing)} importing`, done && `${cvs(done)} imported`, failed && `${cvs(failed)} failed to import`].filter(Boolean).join(", ");
}

/** The newest CV imports, at the top of the open bell; onOpen: a link in it was followed (the bell closes). */
export function CvImportList({ views, onOpen }: { views: CvImportView[]; onOpen: () => void }) {
  return (
    <section className="bell-cv-imports" aria-label="CV imports from Outlook"
      onClick={(e) => { if ((e.target as Element).closest("a")) onOpen(); }}>
      <div className="bell-head">
        <strong>CV imports from Outlook</strong>
        <a href="#/import">All imports</a>
      </div>
      <ul>
        {[...views].reverse().slice(0, 12).map((v) => (
          <li key={`${v.messageId}/${v.attachmentId}`} className={`cv-${stateOf(v.status)}`}>
            <span className="cv-file">{v.fileName}</span>
            <CvImportOutcome view={v} />
          </li>
        ))}
      </ul>
    </section>
  );
}

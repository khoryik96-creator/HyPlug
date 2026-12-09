// The CVs imported from Outlook, WhatsApp and the LinkedIn side panel, in the
// notifications bell (they had an icon of their own): how they are going lights the bell (orange: importing, red:
// one failed, green: imported) and counts in its number until it is opened;
// the browser tab's title shows the same. Open, the bell lists them first,
// with the candidate each became.
import { useEffect } from "react";

import { setTitleCounts, titleWithCounts } from "../../pageTitle";
import { type CvImportView, stateOf, useCvImports } from "./outlookCvImports";

/** The tab's title with the counts in front (pageTitle.ts, where the tab's title is put together). */
export { titleWithCounts };

/** The person's CV imports (none without userId), and how many are importing, and imported or failed since last looked at. */
export function useCvImportCounts(userId: string | undefined) {
  const views = useCvImports(userId);
  const importing = views.filter((v) => stateOf(v.status) === "importing").length;
  const done = views.filter((v) => !v.seen && stateOf(v.status) === "done").length;
  const failed = views.filter((v) => !v.seen && stateOf(v.status) === "failed").length;
  useEffect(() => { setTitleCounts({ importing, done, failed }); }, [importing, done, failed]);
  // Gone (signed out): the title and the icon without the counts. Only then, not
  // before each new count (1.152.0: a CV done reset the icon and restarted the ring).
  useEffect(() => () => { setTitleCounts({ importing: 0, done: 0, failed: 0 }); }, []);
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
    <section className="bell-cv-imports" aria-label="CV imports"
      onClick={(e) => { if ((e.target as Element).closest("a")) onOpen(); }}>
      <div className="bell-head">
        <strong>CV imports</strong>
        <a href="#/import">All imports</a>
      </div>
      <ul>
        {[...views].reverse().slice(0, 12).map((v) => (
          <li key={`${v.messageId}/${v.attachmentId}`} className={`cv-${stateOf(v.status)}`}>
            <CvImportLine view={v} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Where the CV came from: the companion's WhatsApp ("whatsapp:...") or LinkedIn
 * side panel ("linkedin:..."), else Outlook (1.151.1: LinkedIn said "Outlook"). */
export const cameFrom = (v: CvImportView) =>
  v.messageId.startsWith("whatsapp:") ? "WhatsApp" : v.messageId.startsWith("linkedin:") ? "LinkedIn" : "Outlook";

const HAPPENED: Record<CvImportView["status"], string> = {
  uploading: "Sending the CV…",
  reading: "Reading the CV…",
  created: "New candidate",
  unread: "New candidate: their name could not be read from the CV, fill it in",
  added: "CV added to the candidate already in HyPlug",
  duplicate: "Already in HyPlug: this CV was imported before",
  failed: "The CV could not be imported.",
  error: "The CV could not be imported.",
};

/** The name a file gives a candidate until their CV is read (the backend's PlaceholderName), to compare. */
const asName = (fileName: string) => words(fileName.replace(/(.)\.[^.]*$/, "$1"));
const words = (s: string) => s.replace(/[_-]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * One import, read top down: who it is (the candidate, or the file until
 * there is one), what happened, then where it came from and the file
 * (1.148.1: it led with the file's name, "5 pages" for some from WhatsApp,
 * then "Added to 5 pages"). The file is left out when it is the name shown,
 * or no file's name (an older import's "5 pages").
 */
function CvImportLine({ view }: { view: CvImportView }) {
  const failed = stateOf(view.status) === "failed";
  const file = view.candidateId && /\.[a-z0-9]{2,5}$/i.test(view.fileName) && asName(view.fileName) !== words(view.candidateName ?? "") ? ` · ${view.fileName}` : "";
  return (
    <>
      {view.candidateId
        ? <a className="cv-who" href={`#/candidates/${encodeURIComponent(view.candidateId)}`}>{view.candidateName ?? "Open the candidate"}</a>
        : <span className="cv-who">{view.fileName}</span>}
      <span className={failed ? "error" : "cv-what"}>{failed ? (view.error ?? HAPPENED[view.status]) : HAPPENED[view.status]}</span>
      <span className="cv-from muted small">From {cameFrom(view)}{file}</span>
    </>
  );
}

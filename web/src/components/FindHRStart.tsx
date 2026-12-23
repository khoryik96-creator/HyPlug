// Find HR's start and its LinkedIn page (1.240.0), and what it offers when it
// found nobody or stopped (1.254.4). Find HR searches LinkedIn by
// the company's own LinkedIn page (LinkedIn's number for the company, read
// from it), never by typing its name: without a saved page it asks for one,
// saying why, and can save it right there. When "Find HR people" has to open
// the company's LinkedIn page (LinkedIn's number for it is not kept yet), the
// page says so, with the seconds and a Stop, until the search starts or a
// message says why not.
import { useQuery } from "@tanstack/react-query";

import type { Company, Schemas } from "../api/client";
import { companionAtLeast } from "../companion";
import { keptNumber } from "./companyNumber";
import { CompanyLinkedin } from "./LeadCompanyLinkedin";

/** The companion that searches by the company's LinkedIn page alone, whatever LinkedIn's filter bar names it. */
export const BY_PAGE = "1.24.0";

/** No LinkedIn page saved: why Find HR needs it, and (with the permission) the page saved here. */
export function FindHRNeedsPage({ company, canSavePage }: { company: Company; canSavePage: boolean }) {
  return (
    <section className="panel find-hr" aria-label="Find HR">
      <h3>Find HR</h3>
      <p className="muted">
        Find HR searches LinkedIn by the company&apos;s own LinkedIn page, so it finds {company.name}&apos;s people and no one
        else&apos;s, however LinkedIn writes the name. Save its LinkedIn page (linkedin.com/company/…) to search: here, or with Edit company.
      </p>
      {canSavePage && <CompanyLinkedin company={company} canUpdate />}
    </section>
  );
}

/** While the company's LinkedIn page is opened to start a search: what is happening, for how long, and Stop. */
export function FindHRStarting({ name, seconds, onStop }: { name: string; seconds: number; onStop: () => void }) {
  return (
    <div className="hr-status running" role="status">
      <span>Opening {name}&apos;s LinkedIn page to search by it…<span className="muted"> · up to 90s</span></span>
      <span className="studio-timer">{seconds}s</span>
      <button type="button" className="doc-btn" onClick={onStop}>Stop</button>
    </div>
  );
}

/** An older companion still wants LinkedIn's filter bar to name the company: a note to update it (it still searches). */
export function FindHRByPageNote({ version }: { version: string | null }) {
  if (!version || companionAtLeast(version, BY_PAGE)) return null;
  return (
    <p className="muted small">
      Update the LinkedIn companion to {BY_PAGE} (Settings › LinkedIn companion): it searches by the company&apos;s LinkedIn page alone, so a
      company LinkedIn names differently no longer stops the search.
    </p>
  );
}

/**
 * A search that found nobody, or stopped before it found anyone. When it used a number kept from before (not read from
 * the company's LinkedIn page just for it, nor read there again since), it offers to read the page again and search once
 * more with what it says. Why it stopped is said above, with Resume.
 */
export function FindHRNobody({ scan, page, canCheck, onAgain }: { scan: Schemas["HrScan"]; page: string; canCheck: boolean; onAgain: () => void }) {
  const kept = useQuery({ queryKey: ["linkedin-number", scan.companyId, page, scan.startedAt], queryFn: () => keptNumber(scan.companyId, page), enabled: canCheck });
  const stopped = scan.status === "stopped";
  if (kept.isLoading) return null;
  const n = canCheck ? kept.data : null;
  const readForIt = n?.linkedinCompanyId === scan.linkedinCompanyId && Date.parse(n.readAt) > Date.parse(scan.startedAt) - 60_000;
  if (!n || readForIt) return stopped ? null : <p className="muted">LinkedIn showed no one with these job titles here.</p>;
  return <p className="hr-nobody">{!stopped && "Nobody found. "}<button type="button" className="doc-btn" onClick={onAgain}>Check the company&apos;s LinkedIn page again</button></p>;
}

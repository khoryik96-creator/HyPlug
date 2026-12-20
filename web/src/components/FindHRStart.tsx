// Find HR's start and its LinkedIn page (1.236.0). Find HR searches LinkedIn by
// the company's own LinkedIn page (LinkedIn's number for the company, read
// from it), never by typing its name: without a saved page it asks for one,
// saying why, and can save it right there. Once "Find HR people" is pressed
// the page says what it is doing (opening the company's LinkedIn page, with
// the seconds and a Stop) until the search starts or a message says why not.
import type { Company } from "../api/client";
import { companionAtLeast } from "../companion";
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

// Leads › Clients' pull (1.168.0), as CV Studio's Signed clients: for each
// followed company ticked (at most MAX_PULL), LinkedIn's number for it (kept
// from the last pull, else read from its LinkedIn page by the companion), then
// its jobs search (f_C, no keywords) read page by page, as Find on LinkedIn
// reads one. A company that fails is said and the next goes on; Stop ends the
// run and keeps what was found. Nothing is saved: the jobs are picked after.
import { api, type Schemas, unwrap } from "../api/client";
import { companionCall } from "../companion";
import { type JobRow, Stopped, type Walk, walkJobSearch } from "./linkedin/linkedinJobSearch";
import { companyPage } from "./linkedinCompany";

export const MAX_PULL = 15; // companies at a time, as CV Studio
export const PULL_PAGES = 2; // each company's search, pages read by default (1 to 5)

export type ClientCompany = { id: string; name: string; linkedinUrl: string | null };
export type PullStep = { company: string; page: number; pages: number; found: number };
/** unrecorded: pulled, but when (and LinkedIn's number) could not be kept. */
export type PullResult = { done: string[]; failed: { company: string; why: string }[]; stopped: boolean; unrecorded: string[] };

/** Pulls each company's LinkedIn jobs in turn; onJobs gets each page's jobs with the company they were pulled for. */
export async function pullClients({ companies, follows, pages, walk, onJobs, onStep }: {
  companies: ClientCompany[]; follows: ReadonlyMap<string, Schemas["LeadFollow"]>; pages: number;
  /** The run: its operation (Stop cancels it) and stopped flag (read as it changes), how many jobs are kept so far. */
  walk: Walk;
  onJobs: (jobs: JobRow[], company: ClientCompany) => void;
  onStep: (s: PullStep) => void;
}): Promise<PullResult> {
  const out: PullResult = { done: [], failed: [], stopped: false, unrecorded: [] };
  const halted = () => walk.stopped; // read afresh: Stop sets it while a company is pulled
  for (const company of companies.slice(0, MAX_PULL)) {
    if (halted()) { out.stopped = true; break; }
    onStep({ company: company.name, page: 0, pages, found: walk.found() });
    try {
      let number = follows.get(company.id)?.linkedinCompanyId ?? null;
      if (!number) {
        if (!company.linkedinUrl) throw new Error("no LinkedIn page in HyPlug: add it on the company's page");
        // As the companion opens it (https://www.linkedin.com/company/<name>/), whatever way it was saved (1.178.1).
        const page = companyPage(company.linkedinUrl);
        if (!page) throw new Error("its LinkedIn page in HyPlug is not a company page (linkedin.com/company/…): fix it on the company's page");
        number = (await companionCall<{ company_id: string }>("companyId", { operation_id: walk.operation, company_url: page }, 90_000)).company_id;
      }
      if (halted()) throw new Stopped();
      // The same run object throughout: Stop sets its stopped flag, which the search reads.
      walk.pages = pages;
      walk.onJobs = (jobs) => { onJobs(jobs, company); };
      walk.onProgress = (p) => { onStep({ company: company.name, page: p.page, pages: p.pages, found: p.found }); };
      await walkJobSearch(walk, { useOpen: false, query: "", location: "", companyId: number });
      out.done.push(company.name);
      // Its jobs are read: keeping the time and LinkedIn's number may fail on its own, the company still pulled (review of 1.170.1).
      try {
        unwrap(await api.POST("/v1/lead-follows/{companyId}/pulled", { params: { path: { companyId: company.id } }, body: { linkedinCompanyId: number } }));
      } catch { out.unrecorded.push(company.name); }
    } catch (e) {
      if (e instanceof Stopped || halted()) { out.stopped = true; break; }
      out.failed.push({ company: company.name, why: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

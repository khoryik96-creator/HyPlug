// Leads › Clients' pull (1.168.0), as CV Studio's Signed clients: for each
// followed company ticked (at most MAX_PULL), LinkedIn's number for it (the
// one HyPlug keeps, else read from its LinkedIn page: companyNumber.ts), then
// its jobs search (f_C, no keywords) read page by page, as Find on LinkedIn
// reads one. A company that fails is said and the next goes on; Stop ends the
// run and keeps what was found. Nothing is saved: the jobs are picked after.
import { api, unwrap } from "../api/client";
import { companyNumber, maybeTheNumber } from "./companyNumber";
import { type JobRow, Stopped, type Walk, walkJobSearch } from "./linkedin/linkedinJobSearch";

export const MAX_PULL = 15; // companies at a time, as CV Studio
export const PULL_PAGES = 2; // each company's search, pages read by default (1 to 5)

export type ClientCompany = { id: string; name: string; linkedinUrl: string | null };
export type PullStep = { company: string; page: number; pages: number; found: number };
/**
 * unrecorded: pulled, but when could not be kept. nothing: searched by a number kept from before, and no job read, the
 * search done or failed: maybe none are open, maybe the company's LinkedIn page should be read again.
 */
export type PullResult = { done: string[]; failed: { company: string; why: string }[]; stopped: boolean; unrecorded: string[]; nothing: ClientCompany[] };

/** Pulls each company's LinkedIn jobs in turn; onJobs gets each page's jobs with the company they were pulled for. */
export async function pullClients({ companies, pages, walk, again = false, onJobs, onStep }: {
  companies: ClientCompany[]; pages: number;
  /** Reads each company's LinkedIn page again first, even with its number kept. */
  again?: boolean;
  /** The run: its operation (Stop cancels it) and stopped flag (read as it changes), how many jobs are kept so far. */
  walk: Walk;
  onJobs: (jobs: JobRow[], company: ClientCompany) => void;
  onStep: (s: PullStep) => void;
}): Promise<PullResult> {
  const out: PullResult = { done: [], failed: [], stopped: false, unrecorded: [], nothing: [] };
  const halted = () => walk.stopped; // read afresh: Stop sets it while a company is pulled
  for (const company of companies.slice(0, MAX_PULL)) {
    if (halted()) { out.stopped = true; break; }
    onStep({ company: company.name, page: 0, pages, found: walk.found() });
    let kept = again, jobsRead = 0; // kept: by a number its page has not said now
    try {
      if (!company.linkedinUrl) throw new Error("no LinkedIn page in HyPlug: add it on the company's page");
      const number = await companyNumber({ companyId: company.id, linkedinUrl: company.linkedinUrl, run: walk, withName: false, again });
      if (!number) throw new Stopped();
      kept = number.kept;
      // The same run object throughout: Stop sets its stopped flag, which the search reads.
      walk.pages = pages;
      walk.onJobs = (jobs) => { jobsRead += jobs.length; onJobs(jobs, company); };
      walk.onProgress = (p) => { onStep({ company: company.name, page: p.page, pages: p.pages, found: p.found }); };
      await walkJobSearch(walk, { useOpen: false, query: "", location: "", companyId: number.id });
      out.done.push(company.name);
      if (kept && jobsRead === 0) out.nothing.push(company);
      // Its jobs are read: keeping the time may fail on its own, the company still pulled (review of 1.170.1).
      try {
        unwrap(await api.POST("/v1/lead-follows/{companyId}/pulled", { params: { path: { companyId: company.id } }, body: {} }));
      } catch { out.unrecorded.push(company.name); }
    } catch (e) {
      if (e instanceof Stopped || halted()) { out.stopped = true; break; }
      const why = e instanceof Error ? e.message : String(e);
      out.failed.push({ company: company.name, why });
      if (kept && jobsRead === 0 && maybeTheNumber(why)) out.nothing.push(company);
    }
  }
  return out;
}

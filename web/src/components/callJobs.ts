// Which job's description a call page shows beside the CV (1.255.0): the jobs
// the candidate is on first, any other found by a search, and the one chosen
// kept for them in this browser tab, as what is typed on a call is
// (callDraft.ts): there after a reload, gone with the tab or on signing out.
import { api, type Schemas, unwrap } from "../api/client";
import { JOB_STATUS } from "../labels";
import { readCallDraft, writeCallDraft } from "./callDraft";
import { liveApplications } from "./whereNowRules";

type Application = Schemas["Application"];

/** A job to choose; now: they are on it now (not rejected, withdrawn or placed, and the job is not filled or closed). */
export interface CallJob { id: string; name: string; now: boolean }

/** "Finance Manager · Northwind Trading Sdn Bhd", with the job's status unless it is open. */
export const jobName = (title: string, company: string, status: Schemas["JobStatus"] = "open") =>
  `${title} · ${company}${status === "open" ? "" : ` (${JOB_STATUS[status].toLowerCase()})`}`;

/** The jobs a candidate is on or was on, in the order offered: on now and open, on now but on hold, then the earlier
 * ones; the latest added first in each. */
export function callJobs(items: readonly Application[]): CallJob[] {
  const live = new Set(liveApplications(items).map((a) => a.id));
  const rank = (a: Application) => (!live.has(a.id) ? 2 : a.jobStatus === "on_hold" ? 1 : 0);
  return [...items].sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt))
    .map((a) => ({ id: a.jobId, name: jobName(a.jobTitle, a.companyName, a.jobStatus), now: live.has(a.id) }));
}

/** At most this many open jobs in a search's results, and this many others after them. */
const OPEN_SHOWN = 8;
const OTHERS_SHOWN = 6;

/** Jobs whose title, place or company has every word typed: open ones first, then the others, which say what they are. */
export async function searchEveryJob(q: string) {
  const read = async (query: { status?: "open"; limit: number }) => unwrap(await api.GET("/v1/jobs", { params: { query: { q, ...query } } })).items;
  const [open, all] = await Promise.all([read({ status: "open", limit: OPEN_SHOWN }), read({ limit: 100 })]);
  return [...open, ...all.filter((j) => j.status !== "open").slice(0, OTHERS_SHOWN)]
    .map((j) => ({ id: j.id, name: j.title, detail: j.status === "open" ? j.companyName : `${j.companyName} · ${JOB_STATUS[j.status]}` }));
}

/** jobId: the job chosen; foundId: the last one found by a search, still offered beside the candidate's own. */
export interface ChosenJob { jobId: string | null; foundId: string | null }

const PAGE = "candidate.call_job";
const jobIdOf = (v: unknown) => (typeof v === "string" && /^jo_[0-9a-z]+$/.test(v) ? v : null);

/** The job chosen for this candidate earlier in this browser tab (on any of their call pages). */
export function readCallJob(candidateId: string): ChosenJob {
  const d = readCallDraft(PAGE, candidateId);
  return { jobId: jobIdOf(d?.jobId), foundId: jobIdOf(d?.foundId) };
}

export function keepCallJob(candidateId: string, chosen: ChosenJob): void {
  writeCallDraft(PAGE, candidateId, chosen);
}

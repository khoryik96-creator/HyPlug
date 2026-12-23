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
  const jobs = [...items].sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt))
    .map((a) => ({ id: a.jobId, name: jobName(a.jobTitle, a.companyName, a.jobStatus), now: live.has(a.id), added: a.createdAt }));
  // A client's same job again: told apart by the day they were added to each.
  return jobs.map(({ added, ...j }) => (jobs.filter((o) => o.name === j.name).length === 1 ? j
    : { ...j, name: `${j.name}, added ${new Date(added).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` }));
}

/** At most this many of each status when there are too many to list them all. */
const EACH_SHOWN = 10;

/** Jobs whose title, place or company has every word typed: open ones first, then the others, which say what they are,
 * the latest first. more: there are others than these. */
export async function searchEveryJob(q: string) {
  const read = async (query: { status?: Schemas["JobStatus"]; limit: number }) => unwrap(await api.GET("/v1/jobs", { params: { query: { q, ...query } } }));
  const all = await read({ limit: 25 });
  // Too many for one list: some of each status, or open ones alone could fill it and an older closed one never be found.
  const pages = all.nextCursor ? await Promise.all((["open", "on_hold", "filled", "closed"] as const).map((status) => read({ status, limit: EACH_SHOWN }))) : [all];
  const items = pages.flatMap((p) => p.items).sort((a, b) => Number(b.status === "open") - Number(a.status === "open") || b.createdAt.localeCompare(a.createdAt));
  return {
    more: pages.some((p) => Boolean(p.nextCursor)),
    items: items.map((j) => ({ id: j.id, name: j.title, detail: [j.companyName, j.location, j.status !== "open" && JOB_STATUS[j.status]].filter(Boolean).join(" · ") })),
  };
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

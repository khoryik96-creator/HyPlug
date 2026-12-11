// Find on LinkedIn, in Leads › Job leads (HyPlug 1.159.0, companion 1.17.0):
// CV Studio's Job leads search. The companion opens a LinkedIn job search in
// the recruiter's own browser (or uses one they have open) and this page
// walks it as CV Studio's job-search-walk.js does: read the results, scroll
// the list to load the rest of the page (8 scrolls at most), then Next, up to
// the pages asked for or the end. Every read is checked (a page that turned
// into another, or a slow page, is never clicked past twice). The jobs read
// are only shown: nothing is saved until the recruiter picks them.
import { api, type Schemas, unwrap } from "../../api/client";
import { companionCall } from "../../companion";

/** The companion that reads LinkedIn job searches. */
export const JOBS_COMPANION = "1.17.1"; // 1.17.1: a list LinkedIn grew while it was read is read again, not a changed search
export const DEFAULT_PAGES = 3; // as CV Studio
export const MAX_PAGES = 15;
const MAX_JOBS = 600; // CV Studio's cap on one search
const PAUSE_MS = 350;
const READ_MS = 45_000; // a page that takes longer has stalled

/** One job as the companion read it from a results page. */
export interface JobRow {
  url: string; company: string; company_url?: string; role: string; location: string;
  date_posted: string; date_posted_estimate: string; summary: string;
}
interface Snapshot { jobs: JobRow[]; page: number; signature: string; empty: boolean; loading: boolean; has_next: boolean; at_bottom: boolean }

/** What to search: keywords and a location, maybe one company (LinkedIn's number for it), or a search already open. */
export type Search =
  | { useOpen: false; query: string; location: string; companyId?: string }
  | { useOpen: true; tabId: number };

export interface Progress { page: number; pages: number; found: number; waiting: boolean }

export interface Walk {
  operation: string;
  pages: number;
  stopped: boolean;
  /** Each page's jobs as read (may repeat earlier ones; the caller keeps one per ad). */
  onJobs: (jobs: JobRow[]) => void;
  onProgress: (p: Progress) => void;
  /** How many different jobs are kept so far. */
  found: () => number;
  pause?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

export class Stopped extends Error {
  constructor() { super("Stopped."); }
}

function check(walk: Walk) {
  if (walk.stopped) throw new Stopped();
}

/** Opens (or binds to) the search; its tab. */
async function begin(walk: Walk, search: Search): Promise<number> {
  const args = search.useOpen
    ? { use_open: true, source_tab_id: search.tabId }
    : { use_open: false, query: search.query, location: search.location, ...(search.companyId ? { company_id: search.companyId } : {}) };
  const r = await companionCall<{ tab_id: number }>("jobSearchBegin", { operation_id: walk.operation, max_pages: walk.pages, ...args }, 30_000);
  return r.tab_id;
}

// LinkedIn loads more cards into the list as it settles; the companion then
// asks for the list to be read again before it scrolls or pages ({refresh: true}).
const REFRESHES = 3;
const KEPT_CHANGING = "LinkedIn kept changing the results. The jobs found are kept: start again to read more.";
const refreshed = (v: unknown) => typeof v === "object" && v !== null && (v as { refresh?: unknown }).refresh === true;

const read = (walk: Walk, tab: number, method: string, signature?: string) =>
  companionCall<unknown>("jobSearchRead", { operation_id: walk.operation, tab_id: tab, method, ...(signature ? { signature } : {}) }, 30_000);

/** Reads the page until it has settled: the next page after previous, or the same page (currentPage) after a scroll. */
async function settled(walk: Walk, tab: number, previous: Snapshot | null, currentPage = 0): Promise<Snapshot> {
  const pause = walk.pause ?? wait;
  let seen = "";
  const deadline = Date.now() + READ_MS;
  for (let attempt = 0; attempt < 130 && Date.now() < deadline; attempt++) {
    check(walk);
    const r = (await read(walk, tab, "readJobSearch")) as Snapshot;
    check(walk);
    if (!r.loading) {
      if (r.empty) return r;
      const before = previous?.page ?? 0, after = r.page;
      if ((currentPage && after && after !== currentPage) || (before && after && after !== before && after !== before + 1)) {
        throw new Error("LinkedIn's results moved to a different page. The jobs found are kept: start again to read more.");
      }
      const ready = !previous || (before ? after === before + 1 : r.signature !== previous.signature);
      const key = `${String(after)}|${r.signature}`;
      if (ready && (!currentPage || after === currentPage)) {
        if (!before || seen === key) return r;
        seen = key; // a changed page settles over two reads
      } else seen = "";
    } else seen = "";
    if (attempt % 10 === 9) walk.onProgress({ page: (previous?.page ?? 0) + (previous ? 1 : 0), pages: walk.pages, found: walk.found(), waiting: true });
    await pause(PAUSE_MS);
  }
  throw new Error(previous ? "LinkedIn did not finish loading the next page of results. The jobs found are kept."
    : "LinkedIn did not finish loading the job results. The jobs found are kept.");
}

/** Walks the search: each page read, scrolled to its end, then the next, up to walk.pages. Always unbinds at the end. */
export async function walkJobSearch(walk: Walk, search: Search): Promise<void> {
  const pause = walk.pause ?? wait;
  check(walk); // stopped already (while the company's number was found): no LinkedIn tab is opened
  try {
    const tab = await begin(walk, search);
    let previous: Snapshot | null = null;
    for (let index = 0; index < walk.pages; index++) {
      let snapshot = await settled(walk, tab, previous);
      if (snapshot.empty) break;
      walk.onJobs(snapshot.jobs);
      let refreshes = 0;
      for (let scroll = 0; scroll < 8 && !snapshot.at_bottom; scroll++) {
        check(walk);
        const moved = await read(walk, tab, "scrollJobSearch", snapshot.signature);
        check(walk);
        if (refreshed(moved)) { // LinkedIn loaded more cards since the last read: read them, then scroll again
          if (++refreshes > REFRESHES) throw new Error(KEPT_CHANGING);
          snapshot = await settled(walk, tab, null, snapshot.page);
          walk.onJobs(snapshot.jobs);
          scroll--;
          continue;
        }
        if (typeof moved !== "boolean") throw new Error("LinkedIn was still loading. Start again: the jobs found are kept.");
        if (!moved) break;
        await pause(PAUSE_MS);
        snapshot = await settled(walk, tab, null, snapshot.page);
        if (snapshot.empty) break;
        walk.onJobs(snapshot.jobs);
      }
      walk.onProgress({ page: index + 1, pages: walk.pages, found: walk.found(), waiting: false });
      if (index + 1 === walk.pages || !snapshot.has_next || walk.found() >= MAX_JOBS) break;
      previous = snapshot;
      check(walk);
      let advanced = await read(walk, tab, "nextJobSearch", previous.signature);
      check(walk);
      while (refreshed(advanced)) { // the same: read the page again, then page
        if (++refreshes > REFRESHES) throw new Error(KEPT_CHANGING);
        previous = await settled(walk, tab, null, previous.page);
        walk.onJobs(previous.jobs);
        advanced = await read(walk, tab, "nextJobSearch", previous.signature);
        check(walk);
      }
      if (typeof advanced !== "boolean") throw new Error("LinkedIn was still loading. Start again: the jobs found are kept.");
      if (!advanced) break;
    }
  } finally {
    await companionCall("jobSearchEnd", { operation_id: walk.operation }, 5_000).catch(() => undefined);
  }
}

/** The LinkedIn job searches open in this browser's tabs, for "Use a search already open". */
export const openSearches = () => companionCall<{ id: number; title: string; search: string; location: string }[]>("jobSearchTabs", {}, 10_000);

/** Which jobs are in Leads already: the same ad, or the same company and title. */
export async function knownJobs(rows: JobRow[]): Promise<Schemas["JobLeadKnown"][]> {
  const out: Schemas["JobLeadKnown"][] = [];
  for (let i = 0; i < rows.length; i += 500) {
    const items = rows.slice(i, i + 500).map((r) => ({ url: r.url, companyName: r.company.slice(0, 200), title: r.role.slice(0, 200) }));
    out.push(...unwrap(await api.POST("/v1/job-leads/known", { body: { items } })).items);
  }
  return out;
}

/**
 * A job as the capture takes it: its address, company, title, place and posted day. Only a day LinkedIn
 * gives is kept: its "2 weeks ago" is a guess, shown in the pick list as "about", never saved as fact.
 * The card's summary is not the ad's text: the lead offers Read ad for that.
 */
export function captureRow(r: JobRow): Schemas["JobLeadCapture"] {
  return {
    url: `${r.url}/`, companyName: r.company.slice(0, 200), title: r.role.slice(0, 200),
    ...(r.location ? { location: r.location.slice(0, 200) } : {}), ...(r.date_posted ? { postedAt: `${r.date_posted}T00:00:00Z` } : {}),
    // The company's LinkedIn page the card names: kept on the lead, for Find HR to fill in a new company from (1.169.0).
    ...(r.company_url ? { companyUrl: r.company_url.slice(0, 300) } : {}),
  };
}

/** Saves the picked jobs, 100 at a time: how many were new and how many in Leads already. */
export async function savePicked(rows: JobRow[]): Promise<{ created: number; already: number; ids: Map<string, string> }> {
  let created = 0, already = 0;
  const ids = new Map<string, string>();
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100);
    const out = unwrap(await api.POST("/v1/job-leads/capture-batch", { body: { items: part.map(captureRow) } }));
    created += out.created;
    already += out.already;
    out.items.forEach((item, j) => { const r = part[j]; if (r) ids.set(r.url, item.jobLeadId); });
  }
  return { created, already, ids };
}

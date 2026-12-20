// Find HR's run: the companion reads the scan's next page in the recruiter's
// browser and the page is saved, until the scan is done. A page that fails
// is tried again on its own (after 5, 15 and 30 seconds); then the scan stops
// at that page, to resume there. Sign-in and similar stops are not retried.
import { api, type Schemas, unwrap } from "../api/client";
import { companionCall, operationId } from "../companion";

type Scan = Schemas["HrScan"];
interface Page { people: { url: string; name: string; title: string; location: string }[]; has_next: boolean }

export const RETRY_WAITS = [5_000, 15_000, 30_000];
/** A stop a retry cannot get past: the recruiter has to act. */
const NEEDS_YOU = /sign in|stopped|busy|update|connect|company filter|location filter/i;

export interface Run {
  operation: string;
  /** The latest retry message, and when it started, for a tab shown again while it runs. */
  note: string;
  started: number;
  stopped: boolean; // set by stopRun while a read is in progress (read through isStopped)
  /** "Retrying page 2 in 15s (LinkedIn did not finish loading)". */
  onRetry: (message: string) => void;
  wait: (ms: number) => Promise<void>;
}

export function newRun(onRetry: (m: string) => void, wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); })): Run {
  const run: Run = { operation: operationId(), note: "", started: Date.now(), stopped: false, onRetry: (m) => { run.note = m; onRetry(m); }, wait };
  return run;
}

async function savePage(companyId: string, body: Schemas["HrScanPage"]): Promise<Scan> {
  return unwrap(await api.POST("/v1/companies/{companyId}/hr-scan/pages", { params: { path: { companyId } }, body }));
}

const isStopped = (run: Run) => run.stopped;

/** The titles a person's must contain: each keyword, and its "&" / "and" twin ("People & Culture"). */
export function matchWords(keywords: string[]): string {
  const out = new Set<string>();
  for (const k of keywords) {
    out.add(k);
    if (/\s&\s/.test(k)) out.add(k.replace(/\s&\s/g, " and "));
    if (/\sand\s/i.test(k)) out.add(k.replace(/\sand\s/gi, " & "));
  }
  return [...out].join(",");
}

/** Reads the scan's pages from where it is (a stopped scan resumes at its failed page), calling onScan after each. */
export async function runScan(scan: Scan, run: Run, onScan: (s: Scan) => void): Promise<Scan> {
  let s: Scan = scan.status === "stopped" ? { ...scan, status: "running" } : scan; // Resume
  while (s.status === "running" && s.next && !isStopped(run)) {
    const { query, page } = s.next;
    let read: Page | null = null;
    let failure = "";
    for (let attempt = 0; attempt <= RETRY_WAITS.length && !isStopped(run); attempt++) {
      try {
        read = await companionCall<Page>("peoplePage", {
          operation_id: run.operation, company_id: s.linkedinCompanyId, company_name: s.linkedinCompanyName,
          ...(s.geoId && s.countryName ? { geo_id: s.geoId, country: s.countryName } : {}),
          query: s.queries[query], keywords: matchWords(s.keywords), page,
        }, 90_000);
        break;
      } catch (e) {
        failure = e instanceof Error ? e.message : String(e);
        if (gaveUp(e)) cancelRead(run.operation); // the companion may still be reading it: stopped before it is asked again
        const waitMs = RETRY_WAITS[attempt];
        if (isStopped(run) || NEEDS_YOU.test(failure) || waitMs === undefined) break;
        run.onRetry(`Page ${String(page)} did not load (${failure}). Trying again in ${String(waitMs / 1000)}s…`);
        await run.wait(waitMs);
      }
    }
    if (isStopped(run)) break;
    s = read
      ? await savePage(s.companyId, { query, page, people: read.people, hasNext: read.has_next })
      : await savePage(s.companyId, { query, page, error: failure.slice(0, 300) || "The page could not be read." });
    onScan(s);
    run.onRetry("");
  }
  return s;
}

/**
 * Starting a search (1.240.0): the companion opens the company's saved LinkedIn page and reads LinkedIn's number for
 * the company, which every search then uses. It answers within 80 seconds (companion 1.24.0); this waits 90 at most
 * for an older one, so the page always ends with the search or a message, never waiting on.
 */
export const START_WAIT_MS = 90_000;
export interface Starting { operation: string; started: number; stopped: boolean }
export const newStarting = (): Starting => ({ operation: operationId(), started: Date.now(), stopped: false });

/** LinkedIn's number and name for the company, from its LinkedIn page; null once Stop was pressed. */
export async function readCompanyNumber(page: string, starting: Starting): Promise<{ company_id: string; company_name: string } | null> {
  try {
    const id = await companionCall<{ company_id: string; company_name: string }>("companyId", { operation_id: starting.operation, company_url: page }, START_WAIT_MS);
    return starting.stopped ? null : id;
  } catch (e) {
    if (gaveUp(e)) cancelRead(starting.operation); // an older companion reads on: stopped, so it is not left busy
    throw e;
  }
}

/** This page stopped waiting for the companion (companionCall's own message). */
const gaveUp = (e: unknown) => e instanceof Error && /^The LinkedIn companion did not answer/.test(e.message);
const cancelRead = (operation: string) => { void companionCall("cancel", { operation_id: operation }, 5_000).catch(() => undefined); };

/** Stops a search being started: the companion closes the company's page, and its late answer is not used. */
export function stopStarting(starting: Starting) {
  starting.stopped = true;
  cancelRead(starting.operation);
}

/** Stops the read in progress (the companion closes its tab). */
export function stopRun(run: Run) {
  run.stopped = true;
  void companionCall("cancel", { operation_id: run.operation }, 5_000).catch(() => undefined);
}

/** "Farah binti Aziz" -> first "Farah binti", last "Aziz" (one word: first only). */
export function splitName(full: string): { firstName: string; lastName: string } {
  const words = full.trim().split(/\s+/);
  // A contact's names hold 100 characters each.
  if (words.length < 2) return { firstName: (words[0] ?? "").slice(0, 100), lastName: "" };
  return { firstName: words.slice(0, -1).join(" ").slice(0, 100), lastName: (words.at(-1) ?? "").slice(0, 100) };
}

/** Runs going on, by company: a run goes on while its tab is not shown (and shows again when it is). */
export const activeRuns = new Map<string, Run>();

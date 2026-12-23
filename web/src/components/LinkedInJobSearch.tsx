// Leads › Job leads › Find on LinkedIn (HyPlug 1.159.0): the owner's "job
// leads are meant to crawl leads from linkedin", as CV Studio's Job leads
// does it. Job keywords and a location (and maybe one company, by its
// LinkedIn page), and how many pages; the LinkedIn companion opens that
// LinkedIn job search in a background tab of this browser (kept open
// afterwards) and reads it page by page, or reads a search already open.
// Progress shows as it goes, with Stop; then the jobs read are a
// pick-and-save list (LinkedInJobPicks). Nothing is saved without a pick.
import { useEffect, useRef, useState } from "react";

import { api, unwrap } from "../api/client";
import { companiesKey } from "../api/keys";
import { companionAtLeast, companionCall, operationId, useCompanion } from "../companion";
import { companyNumber, maybeTheNumber } from "./companyNumber";
import { companyPage } from "./linkedinCompany";
import {
  DEFAULT_PAGES, JOBS_COMPANION, type JobRow, knownJobs, MAX_PAGES, openSearches, type Search, Stopped, type Walk, walkJobSearch,
} from "./linkedin/linkedinJobSearch";
import { type Known, LinkedInJobPicks } from "./LinkedInJobPicks";
import { type Picked, SearchPicker } from "./SearchPicker";
import "./linkedinJobs.css";

type Status = "idle" | "running" | "done" | "stopped" | "failed";
type Tab = { id: number; title: string; search: string; location: string };
/** A company picked to search the jobs of: its LinkedIn page, if HyPlug has one. */
export type JobsCompany = Picked & { linkedinUrl: string | null };

const pages = new Map<string, string | null>(); // the companies found while typing: their LinkedIn pages
const searchCompanies = async (q: string) => unwrap(await api.GET("/v1/companies", { params: { query: { q, limit: 8 } } })).items.map((c) => {
  pages.set(c.id, c.linkedinUrl ? companyPage(c.linkedinUrl) || null : null);
  return { id: c.id, name: c.name, detail: c.linkedinUrl ? "LinkedIn page" : "No LinkedIn page in HyPlug" };
});

export function LinkedInJobSearch({ canSeeCompanies, company: preset, onClose, onOpenLead }: {
  canSeeCompanies: boolean; company?: JobsCompany | null; onClose: () => void; onOpenLead: (id: string) => void;
}) {
  const companion = useCompanion();
  const [form, setForm] = useState({ mode: "new" as "new" | "open", query: "", location: "", pages: DEFAULT_PAGES, tab: "" });
  const [company, setCompany] = useState<JobsCompany | null>(preset ?? null);
  const [tabs, setTabs] = useState<Tab[] | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [progress, setProgress] = useState({ page: 0, pages: 0, found: 0 });
  const [message, setMessage] = useState("");
  const [usedKept, setUsedKept] = useState(false); // the company's number was kept from before, not read from its page now
  const [rows, setRows] = useState<JobRow[]>([]);
  const [known, setKnown] = useState<Known>(new Map());
  const walk = useRef<Walk | null>(null);
  const asked = useRef(new Set<string>()); // jobs looked up in Leads already
  const checking = useRef<Promise<void>>(Promise.resolve()); // one lookup at a time, in turn
  useEffect(() => () => { if (walk.current) walk.current.stopped = true; }, []); // leaving the page stops reading
  const ready = companion.ready === true && companionAtLeast(companion.version, JOBS_COMPANION);
  const running = status === "running";

  const refreshTabs = async () => {
    setMessage("");
    try { setTabs(await openSearches()); } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); }
  };
  // Each lookup waits for the one before, so the last (at the end of a run) asks again for any whose lookup failed.
  const check = (found: JobRow[]) => {
    const next = checking.current.catch(() => undefined).then(() => lookUp(found));
    checking.current = next;
    return next;
  };
  const lookUp = async (found: JobRow[]) => {
    const fresh = found.filter((r) => !asked.current.has(r.url));
    if (!fresh.length) return;
    for (const r of fresh) asked.current.add(r.url);
    let answers: Awaited<ReturnType<typeof knownJobs>>;
    try { answers = await knownJobs(fresh); } catch (e) { for (const r of fresh) asked.current.delete(r.url); throw e; } // asked again at the end
    setKnown((k) => { const next = new Map(k); fresh.forEach((r, i) => { const a = answers[i]; if (a) next.set(r.url, a); }); return next; });
  };
  // again: the company's LinkedIn page is read again first (the search found nothing with the number kept, or failed).
  const start = async (again = false) => {
    setMessage(""); setUsedKept(again); // until its page has said the number now
    let search: Search;
    if (form.mode === "open") {
      const id = Number(form.tab);
      if (!form.tab || !Number.isInteger(id)) { setMessage("Choose a LinkedIn job search open in a tab (refresh the list)."); return; }
      search = { useOpen: true, tabId: id };
    } else {
      if (!form.query.trim() && !company) { setMessage("Type the job keywords, for example finance manager."); return; }
      search = { useOpen: false, query: form.query.trim(), location: form.location.trim() };
    }
    const byUrl = new Map<string, JobRow>();
    const w: Walk = {
      operation: operationId(), pages: form.pages, stopped: false, found: () => byUrl.size,
      onJobs: (jobs) => { for (const j of jobs) if (!byUrl.has(j.url)) byUrl.set(j.url, j); setRows([...byUrl.values()]); },
      onProgress: (p) => { setProgress({ page: p.page, pages: p.pages, found: p.found }); if (!p.waiting) void check([...byUrl.values()]).catch(() => undefined); },
    };
    walk.current = w;
    setRows([]); setKnown(new Map()); asked.current = new Set(); checking.current = Promise.resolve(); setProgress({ page: 0, pages: form.pages, found: 0 }); setStatus("running");
    let end: Status = "done";
    try {
      if (!search.useOpen && company) {
        if (!company.linkedinUrl) throw new Error(`${company.name} has no LinkedIn page in HyPlug: add it on the company's page first.`);
        // The run's own operation: Stop cancels this read too.
        const number = await companyNumber({ companyId: company.id, linkedinUrl: company.linkedinUrl, run: w, withName: false, again,
          onRead: () => { setMessage(`Finding ${company.name}'s number on LinkedIn…`); } });
        if (!number) throw new Stopped();
        search = { ...search, companyId: number.id };
        setUsedKept(number.kept);
        setMessage("");
      }
      await walkJobSearch(w, search);
    } catch (e) {
      end = e instanceof Stopped || w.stopped ? "stopped" : "failed";
      setMessage(end === "stopped" ? "" : e instanceof Error ? e.message : String(e));
    }
    if (walk.current === w) walk.current = null;
    setStatus(end);
    await check([...byUrl.values()]).catch((e: unknown) => { setMessage(e instanceof Error ? e.message : String(e)); });
  };
  const stop = () => {
    const w = walk.current;
    if (!w) return;
    w.stopped = true;
    void companionCall("cancel", { operation_id: w.operation }, 5_000).catch(() => undefined);
  };
  const reading = Math.min(progress.page + 1, progress.pages);
  return (
    <section className="panel li-search" aria-label="Find on LinkedIn">
      <div className="li-search-head">
        <h3>Find jobs on LinkedIn</h3>
        <button type="button" className="icon-action" aria-label="Close" disabled={running} onClick={onClose}>✕</button>
      </div>
      {!ready && (
        <p className="li-companion-note" role="status">
          {companion.ready === null ? "Checking for the LinkedIn companion…"
            : companion.ready ? `Update the companion to ${JOBS_COMPANION} to read LinkedIn jobs (you have ${companion.version ?? "an older one"}).`
              : "Install the LinkedIn companion in this browser to read LinkedIn jobs (Settings › LinkedIn companion)."}
          {companion.ready !== null && <> <a href="#/companion">How</a></>}
        </p>
      )}
      <form className="li-search-form" onSubmit={(e) => { e.preventDefault(); void start(); }}>
        <div className="li-mode" role="radiogroup" aria-label="Search from">
          <label><input type="radio" name="li-mode" checked={form.mode === "new"} disabled={running} onChange={() => { setForm({ ...form, mode: "new" }); }} /> A new search</label>
          <label><input type="radio" name="li-mode" checked={form.mode === "open"} disabled={running}
            onChange={() => { setForm({ ...form, mode: "open" }); if (!tabs && ready) void refreshTabs(); }} /> Use a search already open</label>
        </div>
        {form.mode === "new" ? (
          <div className="li-fields">
            <label className="field">Job keywords
              <input value={form.query} maxLength={240} placeholder="finance manager" disabled={running} onChange={(e) => { setForm({ ...form, query: e.target.value }); }} />
            </label>
            <label className="field">Location
              <input value={form.location} maxLength={160} placeholder="Malaysia" disabled={running} onChange={(e) => { setForm({ ...form, location: e.target.value }); }} />
            </label>
            {canSeeCompanies && (
              <div className="field li-company">
                <label htmlFor="li-company">Company <span className="muted">(optional)</span></label>
                <SearchPicker id="li-company" value={company} search={searchCompanies} queryKey={[...companiesKey, "li-jobs"]} placeholder="Any company"
                  noMatch="No company by that name." onChange={(p) => { setUsedKept(false); setCompany(p ? { ...p, linkedinUrl: pages.get(p.id) ?? null } : null); }} />
              </div>
            )}
            <PagesField value={form.pages} disabled={running} onChange={(n) => { setForm({ ...form, pages: n }); }} />
          </div>
        ) : (
          <div className="li-fields">
            <label className="field li-open">LinkedIn job search
              <select value={form.tab} disabled={running || !tabs?.length} onChange={(e) => { setForm({ ...form, tab: e.target.value }); }}>
                <option value="">{tabs === null ? "Refresh to list them" : tabs.length ? "Choose one" : "None open: search on LinkedIn first"}</option>
                {tabs?.map((t) => <option key={t.id} value={String(t.id)}>{[t.search, t.location].filter(Boolean).join(" · ") || t.title}</option>)}
              </select>
            </label>
            <button type="button" className="doc-btn" disabled={running || !ready} onClick={() => { void refreshTabs(); }}>Refresh</button>
            <PagesField value={form.pages} disabled={running} onChange={(n) => { setForm({ ...form, pages: n }); }} />
          </div>
        )}
        <div className="row li-go">
          {running ? <button type="button" onClick={stop}>Stop</button>
            : <button type="submit" className="primary" disabled={!ready}>Find on LinkedIn</button>}
          <span className="muted small">The search opens in a LinkedIn tab of this browser, with your own LinkedIn sign-in. Stay signed in to LinkedIn.</span>
        </div>
      </form>
      {running && <p className="li-progress" role="status">{progress.page === 0 && progress.found === 0 && !message ? "Opening the LinkedIn job search…"
        : message || `Page ${String(reading)} of ${String(progress.pages)}, ${String(progress.found)} ${progress.found === 1 ? "job" : "jobs"} so far`}</p>}
      {!running && status !== "idle" && (
        <p className={status === "failed" ? "error" : "li-progress done"} role="status">
          {status === "done" && `Read ${String(progress.page)} ${progress.page === 1 ? "page" : "pages"}: ${String(rows.length)} ${rows.length === 1 ? "job" : "jobs"}.`}
          {status === "stopped" && `Stopped. ${String(rows.length)} ${rows.length === 1 ? "job" : "jobs"} read so far are kept below.`}
          {status === "failed" && message}
          {(status === "done" || (status === "failed" && maybeTheNumber(message))) && usedKept && form.mode === "new" && rows.length === 0 &&
            <> <button type="button" className="doc-btn" onClick={() => { void start(true); }}>Check the company&apos;s LinkedIn page again</button></>}
        </p>
      )}
      {!running && status === "idle" && message && <p className="error" role="alert">{message}</p>}
      {rows.length > 0 && <LinkedInJobPicks rows={rows} known={known} reading={running} onOpenLead={onOpenLead}
        onSaved={(ids) => { setKnown((k) => { const next = new Map(k); ids.forEach((id, url) => next.set(url, { jobLeadId: id, by: "url" })); return next; }); }} />}
    </section>
  );
}

function PagesField({ value, disabled, onChange }: { value: number; disabled: boolean; onChange: (n: number) => void }) {
  return (
    <label className="field li-pages">Pages
      <select value={value} disabled={disabled} onChange={(e) => { onChange(Number(e.target.value)); }}>
        {Array.from({ length: MAX_PAGES }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  );
}

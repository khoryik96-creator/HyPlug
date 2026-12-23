// Leads › Clients (1.168.0), as CV Studio's Signed clients: the agency's
// clients (its companies in the categories chosen here: Signed client, VIP
// client…), each followed by those who want its job ads, and Pull job ads:
// the LinkedIn companion reads the ticked companies' LinkedIn jobs (at most
// 15 at a time), and the jobs picked become leads, into a folder if chosen.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { companionAtLeast, companionCall, operationId, useCompanion } from "../companion";
import { formatDay } from "../labels";
import { type ClientCompany, MAX_PULL, PULL_PAGES, pullClients, type PullResult, type PullStep } from "./clientPull";
import { ErrorMessage } from "./ErrorMessage";
import { useFolderList } from "./folders/useFolders";
import { JOBS_COMPANION, type JobRow, knownJobs, type Walk } from "./linkedin/linkedinJobSearch";
import { type Known, LinkedInJobPicks } from "./LinkedInJobPicks";
import { jobLeadsKey } from "./LeadRow";
import { useFieldSettings } from "./useFieldSettings";
import "./linkedinJobs.css";

const CATEGORIES = "hyplug.leads.clientCategories"; // kept on this device
const TICKS = "hyplug.leads.clientTicks";
const followsKey = ["lead-follows"] as const;
type Company = Schemas["CompanySummary"];

const kept = (key: string): string[] | null => {
  try { const v: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null; } catch { return null; }
};
const keep = (key: string, v: string[]) => { try { window.localStorage.setItem(key, JSON.stringify(v)); } catch { /* only a convenience */ } };

/** The agency's companies in these categories (each list read a page of 100 at a time, at most 2,000). */
async function clientsIn(categories: string[]): Promise<Company[]> {
  const out = new Map<string, Company>();
  for (const category of categories) {
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const got = unwrap(await api.GET("/v1/companies", { params: { query: { category, limit: 100, ...(cursor ? { cursor } : {}) } } }));
      for (const c of got.items) out.set(c.id, c);
      if (!got.nextCursor) break;
      cursor = got.nextCursor;
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function LeadClients({ canManage, canFolders, onOpenLead }: { canManage: boolean; canFolders: boolean; onOpenLead: (id: string) => void }) {
  const queryClient = useQueryClient();
  const fs = useFieldSettings();
  const all = fs.options("company_category");
  const [chosen, setChosen] = useState<string[] | null>(() => kept(CATEGORIES));
  // Until some are chosen here: the categories that say "client" (Signed client, VIP client…), not a prospect.
  // (HyPlug's own categories for a role that may not read the company's: it listed nobody for ever.)
  const listsRead = fs.loaded || fs.failed;
  const categories = chosen ?? (listsRead ? all : []).filter((o) => /client/i.test(`${o.key} ${o.label}`) && !/prospect/i.test(`${o.key} ${o.label}`)).map((o) => o.key);
  const listed = useQuery({ queryKey: ["companies", "clients", categories], queryFn: () => clientsIn(categories), enabled: categories.length > 0 });
  const follows = useQuery({ queryKey: followsKey, queryFn: async () => unwrap(await api.GET("/v1/lead-follows")).items });
  const followed = new Map((follows.data ?? []).map((f) => [f.companyId, f]));
  // Followed companies not in these categories (moved to another, say) are shown too, so they can be pulled or
  // let go (review of 1.170.1); one no longer in HyPlug is left out.
  const elsewhere = listed.data || categories.length === 0
    ? [...followed.keys()].filter((id) => !(listed.data ?? []).some((c) => c.id === id)).sort() : [];
  const outside = useQuery({
    queryKey: ["companies", "clients", "followed", elsewhere], enabled: elsewhere.length > 0,
    queryFn: async () => (await Promise.all(elsewhere.slice(0, 100).map(async (companyId) => {
      const r = await api.GET("/v1/companies/{companyId}", { params: { path: { companyId } } });
      return r.data ?? null; // gone, or no longer to be seen
    }))).filter((c): c is NonNullable<typeof c> => c !== null),
  });
  const companies = { data: listed.data || outside.data ? [...(listed.data ?? []), ...(outside.data ?? [])] as Company[] : undefined, error: listed.error ?? outside.error };
  const [q, setQ] = useState("");
  const [onlyFollowed, setOnlyFollowed] = useState(false);
  const [ticks, setTicks] = useState<string[] | null>(() => kept(TICKS));
  const [pages, setPages] = useState(PULL_PAGES);
  const [folder, setFolder] = useState("");
  const leadFolders = useFolderList("lead", canFolders);
  const companion = useCompanion();
  const ready = companion.ready === true && companionAtLeast(companion.version, JOBS_COMPANION);
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState<PullStep | null>(null);
  const [result, setResult] = useState<PullResult | null>(null);
  const [rows, setRows] = useState<(JobRow & { client: string })[]>([]);
  const [known, setKnown] = useState<Known>(new Map());
  const [problem, setProblem] = useState<unknown>(null);
  const walk = useRef<Walk | null>(null);
  useEffect(() => () => { if (walk.current) walk.current.stopped = true; }, []); // leaving the page stops the pull

  const list = (companies.data ?? []).filter((c) => (!onlyFollowed || followed.has(c.id)) && c.name.toLowerCase().includes(q.trim().toLowerCase()));
  const pullable = (c: Company) => followed.has(c.id) && !!c.linkedinUrl;
  // Until ticked here: the first 15 followed companies that can be pulled.
  const ticked = new Set(ticks ?? (companies.data ?? []).filter(pullable).slice(0, MAX_PULL).map((c) => c.id));
  const toPull = (companies.data ?? []).filter((c) => ticked.has(c.id) && pullable(c));
  const tick = (id: string, on: boolean) => { const next = on ? [...ticked, id] : [...ticked].filter((x) => x !== id); setTicks(next); keep(TICKS, next); };
  const pickCategory = (key: string) => {
    const next = categories.includes(key) ? categories.filter((k) => k !== key) : [...categories, key];
    setChosen(next); keep(CATEGORIES, next);
  };
  const follow = async (c: Company, on: boolean) => {
    setProblem(null);
    try {
      if (on) unwrap(await api.PUT("/v1/lead-follows/{companyId}", { params: { path: { companyId: c.id } } }));
      else unwrap(await api.DELETE("/v1/lead-follows/{companyId}", { params: { path: { companyId: c.id } } }));
    } catch (e) { setProblem(e); }
    await queryClient.invalidateQueries({ queryKey: followsKey });
  };

  // again: these, which no job was read of, once more with their LinkedIn pages read again; what the rest gave stays.
  const pull = async (again: ClientCompany[] | null = null) => {
    const byUrl = new Map((again ? rows : []).map((r) => [r.url, r]));
    const before = again ? result : null;
    const w: Walk = { operation: operationId(), pages, stopped: false, found: () => byUrl.size, onJobs: () => undefined, onProgress: () => undefined };
    walk.current = w;
    setRunning(true); setResult(null); setProblem(null);
    if (!again) { setRows([]); setKnown(new Map()); }
    const out = await pullClients({
      companies: again ?? toPull.map((c): ClientCompany => ({ id: c.id, name: c.name, linkedinUrl: c.linkedinUrl })), pages, walk: w, again: again !== null,
      onJobs: (jobs, company) => { for (const j of jobs) if (!byUrl.has(j.url)) byUrl.set(j.url, { ...j, client: company.name }); setRows([...byUrl.values()]); },
      onStep: setStep,
    });
    if (walk.current === w) walk.current = null;
    const tried = new Set([...out.done, ...out.failed.map((f) => f.company)]); // all of them, unless stopped
    setRunning(false); setStep(null);
    setResult(before ? { ...out, done: [...before.done.filter((c) => !tried.has(c)), ...out.done], failed: [...before.failed.filter((f) => !tried.has(f.company)), ...out.failed],
      nothing: [...before.nothing.filter((c) => !tried.has(c.name)), ...out.nothing] } : out);
    void queryClient.invalidateQueries({ queryKey: followsKey });
    try {
      const found = [...byUrl.values()];
      const answers = await knownJobs(found);
      setKnown(new Map(found.flatMap((r, i) => { const a = answers[i]; return a ? [[r.url, a] as const] : []; })));
    } catch (e) { setProblem(e); }
  };
  const stop = () => {
    const w = walk.current;
    if (!w) return;
    w.stopped = true;
    void companionCall("cancel", { operation_id: w.operation }, 5_000).catch(() => undefined);
  };
  const saved = async (ids: Map<string, string>) => {
    setKnown((k) => { const next = new Map(k); ids.forEach((id, url) => next.set(url, { jobLeadId: id, by: "url" })); return next; });
    void queryClient.invalidateQueries({ queryKey: jobLeadsKey });
    if (!folder || ids.size === 0) return;
    try {
      unwrap(await api.POST("/v1/folders/{folderId}/items", { params: { path: { folderId: folder } }, body: { itemIds: [...ids.values()] } }));
      void queryClient.invalidateQueries({ queryKey: ["folders"] });
    } catch (e) { setProblem(e); }
  };

  return (
    <section className="panel lead-clients" aria-label="Clients">
      <p className="muted small">Follow your clients, then <b>Pull job ads</b>: the LinkedIn companion reads their LinkedIn jobs ({MAX_PULL} companies at a time) and the
        jobs you pick become leads.</p>
      <div className="row lead-client-cats" role="group" aria-label="Clients are companies in">
        <span className="muted small">Clients are companies in:</span>
        {all.map((o) => (
          <button key={o.key} type="button" className={categories.includes(o.key) ? "chip on" : "chip"} aria-pressed={categories.includes(o.key)}
            onClick={() => { pickCategory(o.key); }}>{o.label}</button>
        ))}
      </div>
      <div className="row lead-client-tools">
        <input aria-label="Find a client" placeholder="Find a client" value={q} onChange={(e) => { setQ(e.target.value); }} />
        <label className="small"><input type="checkbox" checked={onlyFollowed} onChange={(e) => { setOnlyFollowed(e.target.checked); }} /> Followed only</label>
        <span className="muted small">{followed.size} followed</span>
      </div>
      <ErrorMessage error={companies.error ?? follows.error ?? problem} />
      {categories.length === 0 && (chosen !== null || listsRead) && <p className="muted">Choose the categories your clients are in.</p>}
      {companies.data && list.length === 0 && <p className="muted">No company here{q.trim() ? " by that name" : ""}.</p>}
      {list.length > 0 && (
        <div className="lead-table">
          <table>
            <thead><tr>
              <th><span className="visually-hidden">Pull</span></th><th>Company</th><th>Category</th><th>LinkedIn</th><th>Last pulled</th><th><span className="visually-hidden">Follow</span></th>
            </tr></thead>
            <tbody>{list.map((c) => {
              const f = followed.get(c.id);
              return (
                <tr key={c.id}>
                  <td>{f && canManage && <input type="checkbox" aria-label={`Pull ${c.name}'s job ads`} checked={ticked.has(c.id) && pullable(c)}
                    disabled={running || !pullable(c) || (!ticked.has(c.id) && toPull.length >= MAX_PULL)}
                    title={pullable(c) ? undefined : "Add its LinkedIn page on the company's page first"}
                    onChange={(e) => { tick(c.id, e.target.checked); }} />}</td>
                  <td><a href={`#/companies/${c.id}`}>{c.name}</a></td>
                  <td className="small">{c.category ? fs.label("company_category", c.category) : ""}</td>
                  <td className="small">{c.linkedinUrl ? "✓" : <a href={`#/companies/${c.id}`} className="muted">No LinkedIn page</a>}</td>
                  <td className="small muted">{f?.lastPulledAt ? formatDay(f.lastPulledAt.slice(0, 10)) : ""}</td>
                  <td>{canManage && (
                    <button type="button" className={f ? "doc-btn on" : "doc-btn"} aria-pressed={!!f} disabled={running} onClick={() => { void follow(c, !f); }}>
                      {f ? "Following" : "Follow"}
                    </button>
                  )}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      {canManage && (
        <div className="row lead-client-pull">
          <label className="field li-pages">Pages each
            <select value={pages} disabled={running} onChange={(e) => { setPages(Number(e.target.value)); }}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          {canFolders && (
            <label className="field">Save picked into
              <select value={folder} onChange={(e) => { setFolder(e.target.value); }}>
                <option value="">No folder</option>
                {(leadFolders.data ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
          )}
          {running ? <button type="button" onClick={stop}>Stop</button>
            : <button type="button" className="primary" disabled={!ready || toPull.length === 0} onClick={() => { void pull(); }}>
              Pull job ads ({toPull.length})
            </button>}
          {!ready && <span className="muted small">{companion.ready === false ? "Install the LinkedIn companion to pull job ads." : `Needs the LinkedIn companion ${JOBS_COMPANION}.`} <a href="#/companion">How</a></span>}
        </div>
      )}
      {running && step && <p className="li-progress" role="status">{step.company}: {step.page === 0 ? "opening its LinkedIn jobs…" : `page ${String(step.page)} of ${String(step.pages)}`}, {step.found} {step.found === 1 ? "job" : "jobs"} so far</p>}
      {result && (
        <div className="li-progress done" role="status">
          <p>{result.stopped ? "Stopped. " : ""}Pulled {result.done.length} {result.done.length === 1 ? "company" : "companies"}: {rows.length} {rows.length === 1 ? "job" : "jobs"}.</p>
          {result.failed.map((f) => <p key={f.company} className="error">{f.company}: {f.why}</p>)}
          {result.nothing.length > 0 && <p>No jobs found at {result.nothing.map((c) => c.name).join(", ")}. <button type="button" className="doc-btn" disabled={running || !ready}
            onClick={() => { void pull(result.nothing); }}>Check {result.nothing.length === 1 ? "its LinkedIn page" : "their LinkedIn pages"} again</button></p>}
          {result.unrecorded.length > 0 && <p className="muted small">When {result.unrecorded.join(", ")} {result.unrecorded.length === 1 ? "was" : "were"} pulled could not be kept: the jobs are below.</p>}
        </div>
      )}
      {rows.length > 0 && <LinkedInJobPicks rows={rows} known={known} reading={running} onOpenLead={onOpenLead} onSaved={(ids) => { void saved(ids); }} />}
    </section>
  );
}

// Lead finder › one run: what was looked for, a few numbers, and the leads
// found, best first: the company's own leads, then (with internet search on)
// the ads found on the internet. Saving a result puts it in Job leads as
// found for the candidate (an internet ad becomes a lead then); ignoring one
// keeps it out of their later runs too. From a result: Link company or Find
// HR (beside the list).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";
import { LeadFindHR } from "./LeadFindHR";
import { SEARCH_PROVIDER } from "./leadSearchLabels";
import { LeadWebResults } from "./LeadWebResults";
import { adLink, jobLeadsKey, LeadCompanyCell, leadSite, PostedDay } from "./LeadRow";

type Run = Schemas["LeadRun"];
type Result = Schemas["LeadRunResult"];
export const leadRunsKey = ["lead-runs"] as const;
const runKey = (id: string) => [...leadRunsKey, "run", id] as const;
const DAY = 86_400_000;

const going = (r: Run | undefined) => r?.status === "queued" || r?.status === "running";

/** Results whose ad was posted (or first seen) in the last 14 days. */
export function freshCount(results: Result[], now = Date.now()): number {
  return results.filter((r) => now - Date.parse(r.lead.postedAt ?? r.lead.firstSeenAt) <= 14 * DAY).length;
}

export function LeadFinderResults({ runId, permissions }: { runId: string; permissions: Permission[] }) {
  const queryClient = useQueryClient();
  const canFindHR = permissions.includes("companies:read") && permissions.includes("contacts:read");
  const run = useQuery({
    queryKey: runKey(runId),
    queryFn: async () => {
      const was = queryClient.getQueryData<Run>(runKey(runId));
      const now = unwrap(await api.GET("/v1/lead-finder/runs/{leadRunId}", { params: { path: { leadRunId: runId } } }));
      // Finished: the list of earlier searches shows its role and status too.
      if (going(was) && !going(now)) void queryClient.invalidateQueries({ queryKey: leadRunsKey, predicate: (q) => q.queryKey[1] !== "run" });
      return now;
    },
    refetchInterval: (q) => (going(q.state.data) ? 2000 : false),
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [hideIgnored, setHideIgnored] = useState(true);
  const [hrFor, setHrFor] = useState<string | null>(null);
  const done = async (r: Run) => {
    queryClient.setQueryData(runKey(runId), r);
    setPicked([]);
    await queryClient.invalidateQueries({ queryKey: jobLeadsKey });
  };
  const save = useMutation({
    mutationFn: async (leadIds: string[]) =>
      unwrap(await api.POST("/v1/lead-finder/runs/{leadRunId}/saves", { params: { path: { leadRunId: runId } }, body: { leadIds } })),
    onSuccess: done,
  });
  const saveWeb = useMutation({
    mutationFn: async (resultIds: string[]) =>
      unwrap(await api.POST("/v1/lead-finder/runs/{leadRunId}/web-saves", { params: { path: { leadRunId: runId } }, body: { resultIds } })),
    onSuccess: done,
  });
  const ignore = useMutation({
    mutationFn: async ({ leadIds, ignored }: { leadIds: string[]; ignored: boolean }) =>
      unwrap(await api.POST("/v1/lead-finder/runs/{leadRunId}/ignores", { params: { path: { leadRunId: runId } }, body: { leadIds, ignored } })),
    onSuccess: done,
  });
  const r = run.data;
  if (!r) return <ErrorMessage error={run.error} />;
  const results = r.results ?? [];
  const shown = hideIgnored ? results.filter((x) => !x.ignored) : results;
  const ignoredCount = results.filter((x) => x.ignored).length;
  const savable = shown.filter((x) => !x.saved && !x.ignored).map((x) => x.lead.id);
  const chosen = picked.filter((id) => savable.includes(id));
  const avg = results.length ? Math.round(results.reduce((s, x) => s + x.relevance, 0) / results.length) : 0;
  const hrLead = results.find((x) => x.lead.id === hrFor)?.lead;
  const busy = save.isPending || ignore.isPending || saveWeb.isPending;
  const web = r.webResults ?? [];

  return (
    <section className="finder-run" aria-label={`Leads found for ${r.candidateName}`}>
      <div className="finder-run-head">
        <h3>Leads for <a href={`#/candidates/${r.candidateId}`}>{r.candidateName}</a></h3>
        {r.titles.length > 0 && <p className="small"><span className="muted">Looked for </span>{r.titles.slice(0, 8).join(" · ")}{r.titles.length > 8 && ` and ${String(r.titles.length - 8)} more`}</p>}
        {r.warning && <p className="finder-warning small" role="status">{r.warning}</p>}
        {r.status !== "failed" && r.warnings.map((w) => <p key={w} className="finder-warning small" role="status">{w}</p>)}
      </div>
      {going(r) && <p className="muted" role="status">Looking through the open leads{r.status === "running" ? " and searching" : ""}… this page fills in by itself.</p>}
      {r.status === "failed" && <p className="error">This search stopped: {r.error ?? "something went wrong"}. Try again.</p>}
      {r.status === "done" && (
        <>
          <div className="finder-kpis">
            <div><strong>{results.length}</strong><span>results (of {r.looked} open leads)</span></div>
            <div><strong>{avg}</strong><span>average search relevance</span></div>
            <div><strong>{freshCount(results)}</strong><span>posted in the last 14 days</span></div>
            {r.provider ? <div><strong>{r.searchCalls}</strong><span>internet searches ({SEARCH_PROVIDER[r.provider]}), {web.length} ads found</span></div>
              : <div><strong>Free</strong><span>your own leads, no paid searches</span></div>}
          </div>
          {results.length === 0 && <p className="muted">No open lead in HyPlug suits this search{web.length > 0 ? " (the internet's ads are below)" : ""}.
            {web.length === 0 && " Add more sources (Leads › Sources), turn on internet search (Settings › Integrations), or widen the places, sites or filters."}</p>}
          {results.length > 0 && (
            <div className="row finder-actions">
              <button type="button" disabled={chosen.length === 0 || busy} onClick={() => { save.mutate(chosen); }}>
                Save selected{chosen.length > 0 && ` (${String(chosen.length)})`}
              </button>
              {ignoredCount > 0 && (
                <label className="small"><input type="checkbox" checked={hideIgnored} onChange={(e) => { setHideIgnored(e.target.checked); }} /> Hide ignored ({ignoredCount})</label>
              )}
              <span className="muted small">Search relevance scores the ad's title, place, date and words, not the CV itself.</span>
            </div>
          )}
          <ErrorMessage error={save.error ?? ignore.error} />
          {shown.length > 0 && (
            <div className={hrLead ? "leads-layout with-hr" : "leads-layout"}>
              <div className="lead-table finder-table">
                <table>
                  <thead><tr>
                    <th><input type="checkbox" aria-label="Select all" checked={savable.length > 0 && chosen.length === savable.length} disabled={savable.length === 0}
                      onChange={(e) => { setPicked(e.target.checked ? savable : []); }} /></th>
                    <th>Search relevance</th><th>Company</th><th>Job</th><th>Where</th><th>Posted</th><th><span className="visually-hidden">Actions</span></th>
                  </tr></thead>
                  <tbody>{shown.map((x) => (
                    <ResultRow key={x.lead.id} result={x} picked={chosen.includes(x.lead.id)} busy={busy} hrOpen={hrFor === x.lead.id}
                      onPick={(on) => { setPicked(on ? [...chosen, x.lead.id] : chosen.filter((id) => id !== x.lead.id)); }}
                      onSave={() => { save.mutate([x.lead.id]); }} onIgnore={(ignored) => { ignore.mutate({ leadIds: [x.lead.id], ignored }); }}
                      onHR={canFindHR ? () => { setHrFor(hrFor === x.lead.id ? null : x.lead.id); } : undefined}
                      onAdd={canFindHR ? () => { setHrFor(x.lead.id); } : undefined} />
                  ))}</tbody>
                </table>
              </div>
              {hrLead && <LeadFindHR key={hrLead.id} lead={hrLead} permissions={permissions} onClose={() => { setHrFor(null); }}
                onSaved={() => { void queryClient.invalidateQueries({ queryKey: runKey(runId) }); }} />}
            </div>
          )}
          {web.length > 0 && (
            <>
              <h4 className="finder-web-heading">From the internet <span className="muted small">· saving one makes it a lead, found for {r.candidateName}</span></h4>
              <LeadWebResults results={web} busy={busy} canSave onSave={(ids) => { saveWeb.mutate(ids); }} label={`Job ads on the internet for ${r.candidateName}`} />
              <ErrorMessage error={saveWeb.error} />
            </>
          )}
        </>
      )}
    </section>
  );
}

function ResultRow({ result: x, picked, busy, hrOpen, onPick, onSave, onIgnore, onHR, onAdd }: {
  result: Result; picked: boolean; busy: boolean; hrOpen: boolean;
  onPick: (on: boolean) => void; onSave: () => void; onIgnore: (ignored: boolean) => void; onHR: (() => void) | undefined;
  /** Opens (never closes) the Find HR panel at its company step. */
  onAdd: (() => void) | undefined;
}) {
  const l = x.lead;
  const link = adLink(l.url);
  return (
    <tr className={x.ignored ? "finder-ignored" : hrOpen ? "lead-open" : undefined}>
      <td className="finder-pick"><input type="checkbox" aria-label={`Select ${l.title} at ${l.companyName}`} checked={picked} disabled={x.saved || x.ignored}
        onChange={(e) => { onPick(e.target.checked); }} /></td>
      <td className="finder-score"><span className="finder-relevance" title="Search relevance">{x.relevance}</span>
        <ul className="finder-why small muted">{x.why.map((w) => <li key={w}>{w}</li>)}</ul></td>
      <LeadCompanyCell name={l.companyName} companyId={l.companyId} page={l.companyLinkedinUrl} onAdd={x.ignored ? undefined : onAdd} />
      <td className="lead-c-job"><div className="lead-title-line"><strong>{l.title}</strong>
        {link && <a className="lead-ad-link" href={link} target="_blank" rel="noreferrer noopener" aria-label={`Open the ad: ${l.title}`} title="Open the ad">↗</a>}</div>
        <div className="muted small">{leadSite(l)}</div></td>
      <td className="lead-c-where">{l.location}</td>
      <td className="lead-c-posted"><PostedDay lead={l} /></td>
      {/* Phones only (the cards have no room beside the score): why, on one line. */}
      <td className="finder-why-phone small muted">{x.why.join(" · ")}</td>
      <td className="finder-row-actions">
        {x.saved ? <span className="finder-saved small">✓ Saved</span>
          : !x.ignored && <button type="button" className="doc-btn" disabled={busy} aria-label={`Save ${l.title} at ${l.companyName}`} onClick={onSave}>Save</button>}
        {onHR && !x.ignored && <button type="button" className="doc-btn" aria-pressed={hrOpen} onClick={onHR}
          aria-label={l.companyId ? `Find HR for ${l.companyName}` : `Link ${l.companyName} to a company`}>{l.companyId ? "Find HR" : "Link company"}</button>}
        {!x.saved && <button type="button" className="link small" disabled={busy} aria-label={`${x.ignored ? "Undo ignore" : "Ignore"}: ${l.title} at ${l.companyName}`}
          onClick={() => { onIgnore(!x.ignored); }}>{x.ignored ? "Undo ignore" : "Ignore"}</button>}
      </td>
    </tr>
  );
}

// Job leads › Find on JobStreet (1.164.0; was Search the internet): JobStreet's ads only. The words typed (a job title or a
// company) and a place, searched with the company's search provider
// (Settings › Integrations) on the job sites and careers pages. A search runs
// on the server (queued → running → done or failed) and this panel follows
// it; only the ads saved become leads. With search Off or Free, it says how
// an owner or admin turns it on.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";
import { JOBSTREET_COUNTRIES, otherPlaces } from "./leadFinderLabels";
import { jobLeadsKey } from "./LeadRow";
import { leadSearchSettingsKey, SEARCH_PROVIDER, usedText } from "./leadSearchLabels";
import { LeadWebResults } from "./LeadWebResults";
import "./lead-search.css";

type Search = Schemas["LeadSearch"];
const searchKey = (id: string) => ["lead-search", id] as const;
const going = (s: Search | undefined) => s?.status === "queued" || s?.status === "running";

export function JobLeadsInternet({ initial, canManage, canSetUp, onClose }: {
  initial: string; canManage: boolean; canSetUp: boolean; onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: leadSearchSettingsKey, queryFn: async () => unwrap(await api.GET("/v1/lead-search/settings")) });
  const [query, setQuery] = useState(initial);
  const [region, setRegion] = useState("Malaysia");
  const [searchId, setSearchId] = useState<string | null>(null);
  const search = useQuery({
    queryKey: searchKey(searchId ?? ""),
    queryFn: async () => {
      const now = unwrap(await api.GET("/v1/lead-searches/{leadSearchId}", { params: { path: { leadSearchId: searchId ?? "" } } }));
      if (!going(now)) void queryClient.invalidateQueries({ queryKey: leadSearchSettingsKey });
      return now;
    },
    enabled: searchId !== null,
    refetchInterval: (q) => (going(q.state.data) ? 1500 : false),
  });
  const start = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/lead-searches", { body: { query: query.trim(), region: region || undefined } })),
    onSuccess: (s: Search) => { queryClient.setQueryData(searchKey(s.id), s); setSearchId(s.id); },
    onError: (e) => { if (e instanceof ApiError && e.code === "LEAD_RUN_BUSY" && typeof e.details.searchId === "string") setSearchId(e.details.searchId); },
  });
  const save = useMutation({
    mutationFn: async (resultIds: string[]) =>
      unwrap(await api.POST("/v1/lead-searches/{leadSearchId}/saves", { params: { path: { leadSearchId: searchId ?? "" } }, body: { resultIds } })),
    onSuccess: async (s: Search) => { queryClient.setQueryData(searchKey(s.id), s); await queryClient.invalidateQueries({ queryKey: jobLeadsKey }); },
  });
  const st = settings.data;
  const s = search.data;
  const results = s?.results ?? [];
  const ready = query.trim().length >= 2 && !start.isPending && !going(s);

  return (
    <section className="panel lead-internet" aria-labelledby="lead-internet-heading">
      <div className="row spread">
        <h3 id="lead-internet-heading">Find on JobStreet</h3>
        <button type="button" className="link small" onClick={onClose}>Close</button>
      </div>
      {!st ? <ErrorMessage error={settings.error} /> : !st.internet ? (
        <div className="lead-internet-off" role="status">
          <p><strong>Internet search is {st.provider === "free" ? "set to Free" : "off"}.</strong>{" "}
            {st.provider === "free" ? "HyPlug looks only at the leads it has: no key, no cost." : "Job leads lists only the leads saved in HyPlug."}</p>
          <p className="small">To find JobStreet&apos;s ads, an owner or admin chooses a search service (Tavily, Brave Search, SerpAPI or
            Serper, each with a free tier) and saves your company&apos;s key in {canSetUp ? <a href="#/integrations">Settings › Integrations</a> : "Settings › Integrations"}.</p>
        </div>
      ) : !canManage ? (
        <p className="muted small">Finding on JobStreet adds leads: it needs permission to manage leads.</p>
      ) : (
        <>
          <form className="row lead-internet-form" onSubmit={(e) => { e.preventDefault(); if (ready) start.mutate(); }}>
            <label className="field">Job title or company
              <input value={query} maxLength={200} placeholder="e.g. Finance Manager" onChange={(e) => { setQuery(e.target.value); }} />
            </label>
            <label className="field lead-internet-region">Where
              <select value={region} onChange={(e) => { setRegion(e.target.value); }}>
                <option value="">Anywhere</option>
                <optgroup label="JobStreet's countries">{JOBSTREET_COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>
                <optgroup label="All other countries">{otherPlaces(JOBSTREET_COUNTRIES).map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>
              </select>
            </label>
            <button type="submit" className="primary" disabled={!ready}>{start.isPending ? "Starting…" : "Search"}</button>
          </form>
          {region && !JOBSTREET_COUNTRIES.includes(region) && (
            <p className="muted small" role="status">JobStreet has no site for {region}: this finds the ads for work there on its Malaysia, Singapore,
              Indonesia and Philippines sites. Lead finder looks on LinkedIn too.</p>
          )}
          <p className="muted small">With {SEARCH_PROVIDER[st.provider]} · {usedText(st)}. Only direct ads are shown, each once.</p>
          <ErrorMessage error={start.error} />
        </>
      )}
      {s && (
        <div className="lead-web-section" aria-live="polite">
          {going(s) && <p className="muted" role="status">{s.status === "queued" ? "Waiting to search…" : `Searching JobStreet for “${s.query}”…`}</p>}
          {s.status === "failed" && <p className="error">The search failed: {s.error ?? "the provider did not answer"}</p>}
          {s.warnings.length > 0 && s.status !== "failed" && <div className="finder-warning small" role="status">{s.warnings.map((w) => <div key={w}>{w}</div>)}</div>}
          {s.status === "done" && (
            <>
              <h4>{results.length} job ad{results.length === 1 ? "" : "s"} for “{s.query}”{s.region ? ` in ${s.region}` : ""}
                <span className="muted small"> · {s.searchCalls} search{s.searchCalls === 1 ? "" : "es"} used</span></h4>
              {results.length === 0 ? <p className="muted">No direct job ad found. Try other words, or another place.</p>
                : <LeadWebResults results={results} busy={save.isPending} canSave={canManage} onSave={(ids) => { save.mutate(ids); }} label="Job ads found on JobStreet" />}
              <ErrorMessage error={save.error} />
            </>
          )}
        </div>
      )}
    </section>
  );
}

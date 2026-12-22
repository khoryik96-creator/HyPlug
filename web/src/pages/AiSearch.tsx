// AI candidate search, CV Studio's AI Crawler on our own candidates: the job
// (dropped or pasted, optional), a boolean and filters choose who to
// consider, the AI ranks the best with reasons and gaps, and writes notes.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { AiError, ended, fixedInSettings } from "../components/AiError";
import { sentence } from "../components/AiNotice";
import { ErrorMessage } from "../components/ErrorMessage";
import { JdDrop } from "../components/JdDrop";
import { BooleanField, SearchFields } from "../components/search/AdvancedSearch";
import { SearchWriter } from "../components/search/SearchWriter";
import { AddResult, UseAJob } from "../components/search/AiSearchJob";
import type { Picked } from "../components/SearchPicker";
import { activeChips, EMPTY, type SearchState, toBody } from "../components/search/candidateSearch";

type Search = Schemas["TalentSearch"];
const RANKS = [10, 15, 20];
const VERDICT: Record<Schemas["TalentVerdict"], string> = { strong: "Strong fit", possible: "Possible fit", weak: "Weak fit" };

export function AiSearch({ canSeeSalary, canReadJd, canUseJob = false, canAddToJob = false }: {
  canSeeSalary: boolean; canReadJd: boolean;
  /** May start from an open job (reads jobs, 1.188.0). */
  canUseJob?: boolean;
  /** May put a result on a job (Add, 1.188.0). */
  canAddToJob?: boolean;
}) {
  const [jd, setJd] = useState("");
  const [job, setJob] = useState<Picked | null>(null); // the job used: its description fills the search
  // The job each search made here was started from: its results' Add puts people on that job. An earlier
  // search, or one started without a job, asks which job (never the job chosen since, ranked for another JD).
  const [searchJobs, setSearchJobs] = useState<Readonly<Record<string, Picked>>>({});
  const [draft, setDraft] = useState<SearchState>(EMPTY);
  const [strict, setStrict] = useState(false);
  const [rank, setRank] = useState(15);
  const [shownId, setShownId] = useState<string | null>(null);
  const history = useQuery({ queryKey: ["talent-searches"], queryFn: async () => unwrap(await api.GET("/v1/talent-searches")).items });
  const start = useMutation({
    mutationFn: async (used: Picked | null) => {
      const search = toBody(draft, "", []); // its page size does not matter here
      return { used, s: unwrap(await api.POST("/v1/talent-searches", { body: { jd: jd.trim() || undefined, search, strict, rank } })) };
    },
    onSuccess: ({ used, s }) => {
      setShownId(s.id);
      if (used) setSearchJobs((m) => ({ ...m, [s.id]: used }));
      void history.refetch();
    },
  });
  const shown = useQuery({
    queryKey: ["talent-search", shownId],
    enabled: shownId !== null,
    queryFn: async () => unwrap(await api.GET("/v1/talent-searches/{searchId}", { params: { path: { searchId: shownId ?? "" } } })),
    refetchInterval: (q) => (q.state.data?.status === "queued" || (q.state.data?.ranking ?? 0) > 0 ? 3000 : false),
  });
  const ready = jd.trim() !== "" || draft.boolean.trim() !== "";
  const filterCount = activeChips({ ...draft, boolean: "" }, (k) => k).length;

  return (
    <main className="ai-search wide">
      <div className="page-head">
        <div>
          <h2>AI candidate search</h2>
          <p className="muted small">Give the job (or a boolean); the AI shortlists from your candidates with why each fits and what is missing.</p>
        </div>
        <a className="doc-btn" href="#/candidates">← Candidates</a>
      </div>
      <div className="ai-layout">
        <form className="panel ai-form" aria-label="What you need" onSubmit={(e) => { e.preventDefault(); start.mutate(job); }}>
          <h3>What you need</h3>
          {canUseJob && <UseAJob job={job} onJob={(j, text) => { setJob(j); if (text) setJd(text); }} />}
          {canReadJd && <JdDrop readText="Check it, then find candidates." onRead={(d) => { setJd([d.title, d.description].filter(Boolean).join("\n\n")); }} />}
          <label className="power-search-field">
            <span className="power-search-label">Job description <span className="muted small">{canReadJd ? "or paste it" : "paste it"} · optional with a boolean</span></span>
            <textarea rows={8} required={!ready} value={jd} maxLength={20000} placeholder="Responsibilities, requirements, tech stack…" onChange={(e) => { setJd(e.target.value); }} />
            <span className="muted small">{jd.length.toLocaleString("en-MY")} characters. The AI looks at responsibilities, requirements, tech stack and nice-to-haves, not the company blurb or benefits.</span>
          </label>
          <SearchWriter draft={draft} onWritten={setDraft} />
          <BooleanField label="Boolean rules / keywords" note="who to consider" value={draft.boolean} onChange={(boolean) => { setDraft((d) => ({ ...d, boolean })); }} />
          <details className="ai-filters">
            <summary>Filters{filterCount > 0 ? ` · ${String(filterCount)} set` : ""} <span className="muted small">status, work authorization, where they live, skills, notice…</span></summary>
            <SearchFields draft={draft} setDraft={setDraft} canSeeSalary={canSeeSalary} />
          </details>
          <div className="ai-options">
            <label className={`toggle-chip${strict ? " on" : ""}`}>
              <input type="checkbox" checked={strict} onChange={(e) => { setStrict(e.target.checked); }} /> Strict must-haves
            </label>
            <label className="row small">The AI ranks the best
              <select value={rank} onChange={(e) => { setRank(Number(e.target.value)); }}>
                {RANKS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
          </div>
          <div className="power-search-actions">
            <button type="submit" disabled={start.isPending}>{start.isPending ? "Finding…" : "Find candidates"}</button>
            <button type="button" className="link" onClick={() => { setJd(""); setJob(null); setDraft(EMPTY); setStrict(false); }}>Clear</button>
          </div>
          {!ready && <p className="muted small">Give a job description or a boolean to start.</p>}
          <ErrorMessage error={start.error} />
        </form>

        <section className="panel ai-out" aria-label="Shortlist">
          <div className="power-search-head">
            <h3>Shortlist</h3>
            {(history.data?.length ?? 0) > 0 && (
              <select aria-label="Earlier searches" value={shownId ?? ""} onChange={(e) => { setShownId(e.target.value || null); }}>
                <option value="">Earlier searches…</option>
                {history.data?.map((h) => <option key={h.id} value={h.id}>{searchLabel(h)}</option>)}
              </select>
            )}
          </div>
          <ErrorMessage error={shown.error} />
          {!shown.data && <p className="muted">Your shortlist shows here: each candidate&apos;s fit, why, and what to ask about.</p>}
          {shown.data && <Shortlist s={shown.data} job={searchJobs[shown.data.id] ?? null} canAdd={canAddToJob} onUseBoolean={(b) => { setDraft((d) => ({ ...d, boolean: b })); }} />}
        </section>
      </div>
    </main>
  );
}

function searchLabel(s: Search): string {
  const when = new Date(s.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const what = (s.jd ?? s.boolean ?? "").split("\n")[0]?.slice(0, 40) ?? "";
  return `${when} · ${what}`;
}

function Shortlist({ s, job, canAdd, onUseBoolean }: { s: Search; job: Picked | null; canAdd: boolean; onUseBoolean: (b: string) => void }) {
  if (s.status === "queued") {
    return <p role="status" className="ai-wait">The AI is ranking {s.sent} of {s.considered} candidates found… this takes a minute.</p>;
  }
  if (s.status === "failed") return <p className="warning" role="alert"><AiError text={sentence(s.error ?? "It could not be ranked")} /></p>;
  const mark = s.boolean ?? s.suggestedBoolean ?? "";
  const newest = Math.max(1, ...s.results.map((r) => r.round));
  const rounds = s.rounds - (s.ranking > 0 ? 1 : 0); // those answered
  return (
    <div className="shortlist">
      <p className="muted small">{s.considered} found by the search · the AI ranked {s.sent}{rounds > 1 ? ` in ${String(rounds)} rounds` : ""}{s.strict ? " · strict must-haves" : ""}</p>
      {s.summary && <p className="ai-notes">{s.summary}</p>}
      {(s.mustHaves.length > 0 || s.niceToHaves.length > 0) && (
        <div className="ai-needs">
          {s.mustHaves.length > 0 && <div><span className="multi-label">Must have</span> {s.mustHaves.map((m) => <span key={m} className="chip">{m}</span>)}</div>}
          {s.niceToHaves.length > 0 && <div><span className="multi-label">Nice to have</span> {s.niceToHaves.map((m) => <span key={m} className="chip soft">{m}</span>)}</div>}
        </div>
      )}
      {s.suggestedBoolean && (
        <div className="ai-boolean">
          <span className="multi-label">Boolean for this job</span> <code>{s.suggestedBoolean}</code>
          <button type="button" className="link small" onClick={() => { onUseBoolean(s.suggestedBoolean ?? ""); }}>Use it</button>
        </div>
      )}
      <ol className="fit-list">
        {s.results.map((r) => (
          <li key={r.candidateId} className={`fit-card ${r.verdict}`}>
            <span className={`fit-score ${r.verdict}`} title={VERDICT[r.verdict]}>{r.fit}</span>
            <div className="fit-main">
              <div className="fit-head">
                <a href={`#/candidates/${r.candidateId}${mark ? `?hl=${encodeURIComponent(mark)}` : ""}`}>{r.name}</a>
                {r.currentTitle && <span className="muted small"> · {r.currentTitle}</span>}
                <span className={`fit-verdict ${r.verdict}`}>{VERDICT[r.verdict]}</span>
                {newest > 1 && r.round === newest && <span className="fit-new" title={`Ranked in round ${String(r.round)}`}>New</span>}
              </div>
              <div className="fit-notes">
                {r.reasons.length > 0 && <ul className="fit-good">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
                {r.gaps.length > 0 && <ul className="fit-gap">{r.gaps.map((x) => <li key={x}>{x}</li>)}</ul>}
              </div>
            </div>
            {canAdd && <AddResult candidateId={r.candidateId} name={r.name} job={job} />}
          </li>
        ))}
      </ol>
      {s.results.length === 0 && <p className="muted">Nobody to show.</p>}
      <RankNext s={s} />
    </div>
  );
}

/** Rank the next ones: the AI ranks the next candidates the search finds, into the same shortlist. */
function RankNext({ s }: { s: Search }) {
  const [rank, setRank] = useState(15);
  const client = useQueryClient();
  const next = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/talent-searches/{searchId}/rounds", { params: { path: { searchId: s.id } }, body: { rank } })),
    onSuccess: (out) => { client.setQueryData(["talent-search", s.id], out); },
  });
  if (s.ranking > 0) {
    return <p role="status" className="ai-wait ai-next">The AI is ranking the next {s.ranking}… they join this list in a minute.</p>;
  }
  if (s.left === 0 && !s.roundError) return null;
  return (
    <div className="ai-next">
      {s.roundError && <p className="warning" role="alert">The next ones could not be ranked: <AiError text={ended(s.roundError)} />{!fixedInSettings(s.roundError) && " Try again."}</p>}
      <div className="ai-next-row">
        <span className="muted small">{s.left > 0 ? `About ${String(s.left)} more found, not ranked yet.` : "More may be found."}</span>
        <label className="row small">Next
          <select aria-label="How many to rank next" value={rank} onChange={(e) => { setRank(Number(e.target.value)); }}>
            {RANKS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <button type="button" disabled={next.isPending} onClick={() => { next.mutate(); }}>{next.isPending ? "Sending…" : `Rank the next ${String(rank)}`}</button>
      </div>
      <ErrorMessage error={next.error} />
    </div>
  );
}

// Leads › Lead finder: pick a candidate and one of their CVs, say where to
// look and which sites (and, with AI, more titles to look for), and Lead
// finder finds the company's own open leads that suit them, and job ads on
// the internet when internet search is on (a job on the core queue). Each search is kept as a run with
// its results; a result goes into Job leads, as found for the candidate, only
// when picked (LeadFinderResults).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, type Permission, type Schemas, unwrap } from "../api/client";
import { candidateKey, candidatesKey } from "../api/keys";
import { formatDay } from "../labels";
import { ErrorMessage } from "./ErrorMessage";
import { FavDropdown } from "./FavDropdown";
import { countryChoices, useFavourites } from "./favourites";
import { LeadFinderOptions, NO_OPTIONS, type Options } from "./LeadFinderOptions";
import { LeadFinderResults, leadRunsKey } from "./LeadFinderResults";
import { LeadFinderTitles } from "./LeadFinderTitles";
import { countriesOf, DEFAULT_PORTALS, FINDER_COUNTRIES, INTERNET_PLACES, MAX_PLACES, placeName } from "./leadFinderLabels";
import { localDay } from "./LeadRow";
import { SearchPicker } from "./SearchPicker";
import "./lead-finder.css";

type Picked = { id: string; name: string };
type Run = Schemas["LeadRun"];

/** Candidates by name, for a SearchPicker (Lead finder's candidate). */
export const searchCandidates = async (q: string) =>
  unwrap(await api.GET("/v1/candidates", { params: { query: { q, limit: 8 } } })).items.map((c) => ({ id: c.id, name: c.fullName, detail: c.currentTitle }));

/** Why a CV cannot be used, or "" when it can. */
export function cvProblem(d: Schemas["Document"]): string {
  if (d.source === "formatted") return "a formatted CV";
  if (d.status !== "extracted") return "not read yet";
  return "";
}

/** candidateId: the candidate to start with ("" for none), from the address. Render it with key={candidateId}. */
export function LeadFinder({ permissions, candidateId }: { permissions: Permission[]; candidateId: string }) {
  const queryClient = useQueryClient();
  const favs = useFavourites();
  const [picked, setPicked] = useState<Picked | null>(null);
  const start = useQuery({
    queryKey: candidateKey(candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId } } })),
    enabled: candidateId !== "" && picked === null,
  });
  // The candidate from the address, until another is picked (or Change clears it).
  const [cleared, setCleared] = useState(false);
  const candidate = picked ?? (!cleared && start.data ? { id: start.data.id, name: start.data.fullName } : null);
  const [documentId, setDocumentId] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [chosen, setChosen] = useState<string[]>(["Malaysia"]);
  const [typed, setTyped] = useState("");
  const [options, setOptions] = useState<Options>(NO_OPTIONS);
  const [runId, setRunId] = useState<string | null>(null);
  const [aiTitles, setAiTitles] = useState<string[]>([]);

  const cvs = useQuery({
    queryKey: ["candidate-documents", candidate?.id, "lead-finder"],
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/documents", { params: { path: { candidateId: candidate?.id ?? "" } } })).items,
    enabled: candidate !== null,
  });
  const usable = (cvs.data ?? []).filter((d) => d.source !== "formatted");
  const firstReadable = usable.find((d) => cvProblem(d) === "")?.id ?? "";
  const docId = usable.some((d) => d.id === documentId && cvProblem(d) === "") ? documentId : firstReadable;

  const runs = useQuery({
    queryKey: [...leadRunsKey, candidate?.id ?? ""],
    queryFn: async () => unwrap(await api.GET("/v1/lead-finder/runs", { params: { query: { candidateId: candidate?.id, limit: 10 } } })).items,
  });
  const shownRun = runId ?? runs.data?.[0]?.id ?? null;
  const countries = countriesOf(chosen, typed);
  const country = favs.of("country");

  const find = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/lead-finder/runs", { body: {
      candidateId: candidate?.id ?? "", documentId: docId, targetRole: targetRole.trim() || undefined, countries, portals: DEFAULT_PORTALS, titles: aiTitles.length ? aiTitles : undefined,
      context: options.context.trim() || undefined, industry: options.industry.trim() || undefined, depth: options.depth, filters: options.filters,
    } })),
    onSuccess: async (run: Run) => { setRunId(run.id); await queryClient.invalidateQueries({ queryKey: leadRunsKey }); },
    onError: (e) => { if (e instanceof ApiError && e.code === "LEAD_RUN_BUSY" && typeof e.details.runId === "string") setRunId(e.details.runId); },
  });
  const ready = candidate !== null && docId !== "" && countries.length > 0;
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const pick = (p: Picked | null) => { setPicked(p); setCleared(p === null); setDocumentId(""); setRunId(null); setAiTitles([]); };

  return (
    <div className="lead-finder">
      <form className="panel finder-form" onSubmit={(e) => { e.preventDefault(); if (ready) find.mutate(); }} aria-label="Find leads for a candidate">
        <p className="muted small finder-intro">Finds open job leads in HyPlug that suit a candidate's CV, and job ads on LinkedIn and JobStreet when internet search is on
          (Settings › Integrations). Only what you pick goes into Job leads.</p>
        <div className="finder-grid">
          <div className="field"><label htmlFor="finder-candidate">Candidate</label>
            <SearchPicker id="finder-candidate" value={candidate} onChange={pick} search={searchCandidates} queryKey={candidatesKey}
              placeholder="Search by name" noMatch="No candidate by that name." />
          </div>
          <label className="field">CV
            <select value={docId} disabled={!candidate || usable.length === 0} onChange={(e) => { setDocumentId(e.target.value); }}>
              {!candidate && <option value="">Pick a candidate first</option>}
              {candidate && cvs.isSuccess && usable.length === 0 && <option value="">No CV the candidate sent</option>}
              {usable.map((d) => {
                const why = cvProblem(d);
                return <option key={d.id} value={d.id} disabled={why !== ""}>{d.fileName} · {formatDay(localDay(d.createdAt))}{why && ` (${why})`}</option>;
              })}
            </select>
          </label>
        </div>
        {candidate && cvs.isSuccess && usable.length > 0 && firstReadable === "" && <p className="error small">None of this candidate's CVs has been read yet: open the candidate and read one first.</p>}
        <label className="field">Target role <span className="muted small">(optional: left empty, it comes from the CV)</span>
          <input value={targetRole} maxLength={200} placeholder="e.g. Data Engineer" onChange={(e) => { setTargetRole(e.target.value); }} />
        </label>
        <LeadFinderTitles key={`${candidate?.id ?? ""}-${docId}`} candidateId={candidate?.id ?? ""} documentId={docId} targetRole={targetRole}
          countries={countries} value={aiTitles} onChange={setAiTitles} />
        <fieldset className="finder-chips">
          <legend>Where</legend>
          {FINDER_COUNTRIES.map((c) => (
            <button key={c} type="button" className={chosen.includes(c) ? "chip on" : "chip"} aria-pressed={chosen.includes(c)}
              onClick={() => { setChosen(toggle(chosen, c)); }}>{c}</button>
          ))}
          {chosen.filter((c) => !FINDER_COUNTRIES.includes(c)).map((c) => (
            <button key={c} type="button" className="chip on" aria-label={`Take off ${c}`} title="Take off" onClick={() => { setChosen(toggle(chosen, c)); }}>{c} ×</button>
          ))}
          <span className="fav-dropdown-add">
            <FavDropdown inline aria-label="Add a country" noun="countries" fav={country} disabled={countries.length >= MAX_PLACES}
              text={countries.length >= MAX_PLACES ? `${String(MAX_PLACES)} places at most` : "+ Add a country"}
              choices={countryChoices(country, { named: placeName }).filter((c) => !chosen.includes(c.label))}
              onPick={(code) => { setChosen((now) => (now.includes(placeName(code)) ? now : [...now, placeName(code)])); }} />
          </span>
          <input aria-label="Other countries or cities" className="finder-more-places" value={typed} placeholder="Other places, comma separated"
            onChange={(e) => { setTyped(e.target.value); }} />
          {countries.length > INTERNET_PLACES && <p className="muted small finder-first-places">The internet is searched for the first {INTERNET_PLACES} ({countries.slice(0, INTERNET_PLACES).join(", ")}); your
            company's own leads count in all of them.</p>}
        </fieldset>
        <LeadFinderOptions value={options} onChange={setOptions} />
        <div className="row finder-go">
          <button type="submit" disabled={!ready || find.isPending}>{find.isPending ? "Starting…" : "Find leads"}</button>
          {!ready && <span className="muted small">{!candidate ? "Pick a candidate." : docId === "" ? "Pick a CV that has been read." : "Pick where to look."}</span>}
        </div>
        <ErrorMessage error={find.error} />
      </form>
      <ErrorMessage error={runs.error} />
      {runs.data && runs.data.length > 1 && (
        <div className="row finder-runs">
          <label className="small">Earlier searches
            <select value={shownRun ?? ""} onChange={(e) => { setRunId(e.target.value); }}>
              {runs.data.map((r) => <option key={r.id} value={r.id}>{r.candidateName} · {r.role ?? r.input.targetRole ?? "role from the CV"} · {formatDay(localDay(r.createdAt))}</option>)}
            </select>
          </label>
        </div>
      )}
      {shownRun && <LeadFinderResults key={shownRun} runId={shownRun} permissions={permissions} />}
      {runs.isSuccess && runs.data.length === 0 && !shownRun && <p className="muted finder-none">No searches yet{candidate ? ` for ${candidate.name}` : ""}.</p>}
    </div>
  );
}

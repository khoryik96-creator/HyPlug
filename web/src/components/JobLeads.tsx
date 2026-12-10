// Leads › Job leads: the one list of leads, whatever brought each in (a
// source, saved by hand, the LinkedIn companion, Lead finder, the internet),
// a page at a time, with filters, and a side panel for one lead (its details,
// or Find HR). Search the internet (JobLeadsInternet) looks for ads not saved yet;
// Find on LinkedIn reads a LinkedIn job search through the companion and saves
// the jobs picked. #/leads?lead=<id> opens that lead's panel.
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { candidatesKey } from "../api/keys";
import { keysOf, LEAD_ORIGIN, LEAD_STATUS } from "../labels";
import { hashParam } from "../hashQuery";
import { ErrorMessage } from "./ErrorMessage";
import { JobLeadsInternet } from "./JobLeadsInternet";
import { jobLeadKey, LeadDetail } from "./LeadDetail";
import { searchCandidates } from "./LeadFinder";
import { LeadFindHR } from "./LeadFindHR";
import { findHrButtonId, jobLeadsKey, leadButtonId, LeadRow, type PanelMode } from "./LeadRow";
import { LeadSaveAd } from "./LeadSaveAd";
import { type JobsCompany, LinkedInJobSearch } from "./LinkedInJobSearch";
import { companyPage } from "./linkedinCompany";
import { type Picked, SearchPicker } from "./SearchPicker";

type Lead = Schemas["JobLead"];
type Filters = {
  status: Schemas["LeadStatus"] | ""; origin: Schemas["LeadOrigin"] | ""; open: "" | "true" | "false"; q: string; favorites: boolean;
  foundFor: Picked | null; // only the leads saved for this candidate (Lead finder)
};
type Panel = { lead: Lead; mode: PanelMode };

const PAGE = 100;
// Where leads come from, to filter by. Saving a Lead finder result from the
// company's own leads never copies a lead (those are found under "Found
// for"), so none comes from "finder"; an ad saved from the internet is "web".
const ORIGINS = keysOf(LEAD_ORIGIN).filter((o) => o !== "finder");

export function JobLeads({ permissions, titleId }: { permissions: Permission[]; titleId: string }) {
  const queryClient = useQueryClient();
  const canManage = permissions.includes("leads:manage");
  const canFindHR = permissions.includes("companies:read") && permissions.includes("contacts:read");
  const canSeeCandidates = permissions.includes("candidates:read");
  const [filters, setFilters] = useState<Filters>({ status: "", origin: "", open: "true", q: "", favorites: false, foundFor: null });
  const [internet, setInternet] = useState<string | null>(null); // Search the internet, open with these words
  const list = useInfiniteQuery({
    queryKey: [...jobLeadsKey, filters],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => unwrap(await api.GET("/v1/job-leads", {
      params: { query: {
        status: filters.status || undefined, origin: filters.origin || undefined, open: filters.open === "" ? undefined : filters.open === "true",
        q: filters.q.trim() || undefined, favorites: filters.favorites || undefined, candidateId: filters.foundFor?.id, cursor: pageParam, limit: PAGE,
      } },
    })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const leads = list.data?.pages.flatMap((p) => p.items);
  const [adding, setAdding] = useState(false);
  const [finding, setFinding] = useState<{ company: JobsCompany | null } | null>(null); // Find on LinkedIn
  // One lead's panel beside the list: the newest copy of it read or saved here, so a change from the panel
  // sends its current version even once a filter hides it (its status changed, say).
  const [panel, setPanel] = useState<Panel | null>(null);
  const inList = panel ? leads?.find((l) => l.id === panel.lead.id) : undefined;
  if (panel && inList && inList !== panel.lead && inList.version >= panel.lead.version) setPanel({ ...panel, lead: inList });
  const shown = panel && inList && inList.version >= panel.lead.version ? { ...panel, lead: inList } : panel;
  const savedLead = (saved: Lead) => {
    setPanel((p) => (p?.lead.id === saved.id && saved.version >= p.lead.version ? { ...p, lead: saved } : p));
  };
  const closePanel = () => {
    setPanel(null);
    // Back to the button the panel was opened from; to the page's title once a filter hides its row.
    const from = shown ? document.getElementById(shown.mode === "hr" ? findHrButtonId(shown.lead.id) : leadButtonId(shown.lead.id)) : null;
    (from ?? document.getElementById(titleId))?.focus();
  };
  const toggle = (l: Lead, mode: PanelMode) => { setPanel(shown?.lead.id === l.id && shown.mode === mode ? null : { lead: l, mode }); };
  const openSaved = async (id: string) => {
    const lead = await queryClient.query({
      queryKey: jobLeadKey(id), queryFn: async () => unwrap(await api.GET("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: id } } })),
    });
    setPanel({ lead, mode: "detail" });
  };
  // A lead's own address (#/leads?lead=<id>: the companion's Open in HyPlug) opens its panel.
  useEffect(() => {
    const follow = () => { const id = hashParam("lead"); if (id) void openSaved(id).catch(() => undefined); };
    follow();
    window.addEventListener("hashchange", follow);
    return () => { window.removeEventListener("hashchange", follow); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once: openSaved only reads the cache and sets the panel
  const findJobsAt = async (l: Lead) => {
    const c = l.companyId ? unwrap(await api.GET("/v1/companies/{companyId}", { params: { path: { companyId: l.companyId } } })) : null;
    setFinding({ company: c ? { id: c.id, name: c.name, linkedinUrl: c.linkedinUrl ? companyPage(c.linkedinUrl) || null : null } : null });
    window.scrollTo({ top: 0 });
  };
  const typed = filters.q.trim();
  const filtered = filters.status !== "" || filters.origin !== "" || filters.open !== "true" || filters.favorites || filters.foundFor !== null;
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => { setFilters({ ...filters, [k]: v }); };
  const fromLinkedIn = filters.origin === "linkedin";
  return (
    <>
      <div className="row lead-filters">
        <input aria-label="Search leads" placeholder="Search company, job or place" value={filters.q} onChange={(e) => { set("q", e.target.value); }} />
        <button type="button" className="doc-btn lead-internet-button" aria-expanded={internet !== null}
          onClick={() => { setInternet(internet === null ? filters.q.trim() : null); }}>🔎 Search the internet</button>
        <select aria-label="Status" value={filters.status} onChange={(e) => { set("status", e.target.value as Filters["status"]); }}>
          <option value="">Any status</option>
          {keysOf(LEAD_STATUS).map((s) => <option key={s} value={s}>{LEAD_STATUS[s]}</option>)}
        </select>
        <select aria-label="Came from" value={filters.origin} onChange={(e) => { set("origin", e.target.value as Filters["origin"]); }}>
          <option value="">From anywhere</option>
          {ORIGINS.map((o) => <option key={o} value={o}>{LEAD_ORIGIN[o]}</option>)}
        </select>
        <select aria-label="Openings" value={filters.open} onChange={(e) => { set("open", e.target.value as Filters["open"]); }}>
          <option value="true">Still listed</option><option value="false">Closed</option><option value="">Listed or closed</option>
        </select>
        <button type="button" className={filters.favorites ? "doc-btn lead-fav-filter on" : "doc-btn lead-fav-filter"} aria-pressed={filters.favorites}
          onClick={() => { set("favorites", !filters.favorites); }}>★ My favourites</button>
        {canSeeCandidates && (
          <div className="lead-found-filter">
            <label htmlFor="lead-found-for" className="muted small">Found for</label>
            <SearchPicker id="lead-found-for" value={filters.foundFor} onChange={(p) => { set("foundFor", p); }} search={searchCandidates}
              queryKey={candidatesKey} placeholder="Any candidate" noMatch="No candidate by that name." />
          </div>
        )}
        {canManage && (
          <span className="row lead-add-buttons">
            {!finding && <button type="button" className="doc-btn" onClick={() => { setFinding({ company: null }); }}>Find on LinkedIn</button>}
            {!adding && <button type="button" className="lead-save-button" onClick={() => { setAdding(true); }}>+ Save a lead</button>}
          </span>
        )}
      </div>
      {internet !== null && <JobLeadsInternet key={internet} initial={internet} canManage={canManage} canSetUp={permissions.includes("integrations:manage")}
        onClose={() => { setInternet(null); }} />}
      {canManage && finding && <LinkedInJobSearch key={finding.company?.id ?? "any"} canSeeCompanies={permissions.includes("companies:read")}
        company={finding.company} onClose={() => { setFinding(null); }} onOpenLead={(id) => { void openSaved(id); }} />}
      {canManage && adding && <LeadSaveAd onDone={() => { setAdding(false); }} onOpen={(id) => { void openSaved(id); }} />}
      <div className={shown ? "leads-layout with-hr" : "leads-layout"}>
        <section className="panel" aria-label="Hiring leads">
          <ErrorMessage error={list.error} />
          {leads?.length === 0 && fromLinkedIn && !filters.foundFor && !filters.favorites && (
            <p className="muted lead-empty-linkedin">
              No leads from LinkedIn{filters.q.trim() ? " match these words" : " yet"}.
              {canManage && " Bring LinkedIn jobs in with Find on LinkedIn (above), or open a job ad on LinkedIn and click Save this job ad in the companion's side panel."}
            </p>
          )}
          {leads?.length === 0 && !(fromLinkedIn && !filters.foundFor && !filters.favorites) && (
            <p className="muted">
              {typed ? <>None match “{typed}”{filtered ? " with these filters" : ""}.</>
                : <>No leads {filtered ? "here" : "saved"}{filters.foundFor ? ` found for ${filters.foundFor.name}` : filters.favorites ? " among your favourites" : " yet"}.</>}
              {canManage && !typed && !filters.favorites && !filters.foundFor && " Save an ad you found, or add a source that brings them in."}
              {typed && (
                <button type="button" className="link lead-empty-search" onClick={() => { setInternet(typed); }}>Search the internet for “{typed}”</button>
              )}
            </p>
          )}
          {leads && leads.length > 0 && (
            <div className="lead-table">
              <table>
                <thead><tr>
                  <th><span className="visually-hidden">Favourite</span></th><th>Company</th><th>Job</th><th>Where</th><th className="lead-c-from">From</th><th>Posted</th><th>Status</th>
                  {canFindHR && <th><span className="visually-hidden">Find HR</span></th>}
                </tr></thead>
                <tbody>{leads.map((l) => (
                  <LeadRow key={l.id} lead={l} canManage={canManage} open={shown?.lead.id === l.id ? shown.mode : null} onSaved={savedLead}
                    onOpen={() => { toggle(l, "detail"); }} onFindHR={canFindHR ? () => { toggle(l, "hr"); } : undefined}
                    onAddCompany={canFindHR ? () => { setPanel({ lead: l, mode: "hr" }); } : undefined} />
                ))}</tbody>
              </table>
            </div>
          )}
          {list.hasNextPage && (
            <div className="row lead-more">
              <button type="button" disabled={list.isFetchingNextPage} onClick={() => { void list.fetchNextPage(); }}>
                {list.isFetchingNextPage ? "Loading…" : "Show more"}
              </button>
            </div>
          )}
        </section>
        {shown?.mode === "hr" && <LeadFindHR key={`hr-${shown.lead.id}`} lead={shown.lead} permissions={permissions} onClose={closePanel} onSaved={savedLead} />}
        {shown?.mode === "detail" && <LeadDetail key={`detail-${shown.lead.id}`} lead={shown.lead} canManage={canManage} onClose={closePanel} onSaved={savedLead}
          // Not while a LinkedIn search is open: it would replace that search and its jobs not saved yet.
          onFindJobs={canManage && !finding && shown.lead.companyId && permissions.includes("companies:read") ? () => { void findJobsAt(shown.lead); } : undefined}
          onFindHR={canFindHR ? () => { setPanel({ lead: shown.lead, mode: "hr" }); } : undefined} />}
      </div>
    </>
  );
}

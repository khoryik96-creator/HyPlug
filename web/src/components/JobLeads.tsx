// Leads › Job leads: the one list of leads, a page at a time, from the two
// sites leads come from (1.164.0): LinkedIn (Find new ads › LinkedIn reads a LinkedIn
// job search through the companion and saves the jobs picked) and JobStreet
// (Find new ads › JobStreet, JobLeadsInternet, searches its ads with the company's
// search provider). A few filters (the site, status, favourites, closed too)
// and a side panel for one lead (its details, or Find HR). Who a lead was
// found for is Lead finder's. #/leads?lead=<id> opens that lead's panel (with
// &pitch=<candidate>: the email pitching them to its company; &hr=1: Find HR).
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { keysOf, LEAD_STATUS } from "../labels";
import { hashParam } from "../hashQuery";
import { ErrorMessage } from "./ErrorMessage";
import { JobLeadsInternet } from "./JobLeadsInternet";
import { useFolderView, WithFolders } from "./folders/FolderView";
import { jobLeadKey, LeadDetail } from "./LeadDetail";
import { useLeadPeople } from "./LeadPeople";
import { LeadFindHR } from "./LeadFindHR";
import { findHrButtonId, jobLeadsKey, leadButtonId, LeadRow, type PanelMode } from "./LeadRow";
import { LeadSaveAd } from "./LeadSaveAd";
import { type JobsCompany, LinkedInJobSearch } from "./LinkedInJobSearch";
import { companyPage } from "./linkedinCompany";
import { PickBar } from "./SeparateEmail";
import { useRowPicking } from "./useRowPicking";

type Lead = Schemas["JobLead"];
type Site = "" | "linkedin" | "jobstreet";
type Filters = { status: Schemas["LeadStatus"] | ""; site: Site; closedToo: boolean; q: string; favorites: boolean };
/** asked: which time an address asked for a pitch, so that asking again opens it again. */
type Panel = { lead: Lead; mode: PanelMode; pitch?: string; asked?: number };

const PAGE = 100;
/** The sites leads come from (another is added here once it is wanted). */
const SITES: [Site, string][] = [["", "All"], ["linkedin", "LinkedIn"], ["jobstreet", "JobStreet"]];

export function JobLeads({ permissions, titleId, meId = "" }: { permissions: Permission[]; titleId: string; meId?: string }) {
  const queryClient = useQueryClient();
  // Folders of leads (1.167.0): leads chosen in the list go in, a folder open shows only its leads.
  const canFolders = permissions.includes("folders:use");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const unchoose = () => { setChosen(new Set()); };
  const folders = useFolderView("lead", canFolders, meId, unchoose);
  const canManage = permissions.includes("leads:manage");
  const canFindHR = permissions.includes("companies:read") && permissions.includes("contacts:read");
  const [filters, setFilters] = useState<Filters>({ status: "", site: "", closedToo: false, q: "", favorites: false });
  const [internet, setInternet] = useState<string | null>(null); // Find on JobStreet, open with these words
  const list = useInfiniteQuery({
    queryKey: [...jobLeadsKey, filters, folders.filter],
    enabled: folders.ready,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => unwrap(await api.GET("/v1/job-leads", {
      params: { query: {
        status: filters.status || undefined, site: filters.site || undefined, open: filters.closedToo ? undefined : true,
        q: filters.q.trim() || undefined, favorites: filters.favorites || undefined, folder: folders.filter, cursor: pageParam, limit: PAGE,
      } },
    })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const leads = list.data?.pages.flatMap((p) => p.items);
  const people = useLeadPeople(useMemo(() => (leads ?? []).map((l) => l.id), [leads]), permissions.includes("candidates:read"));
  const ids = leads?.map((l) => l.id) ?? [];
  const picking = useRowPicking({
    ids, chosen, enabled: canFolders, clear: unchoose,
    set: (some, on) => { setChosen((was) => { const next = new Set(was); for (const id of some) { if (on) next.add(id); else next.delete(id); } return next; }); },
  });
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
  const openSaved = async (id: string, to: Omit<Panel, "lead"> = { mode: "detail" }) => {
    const lead = await queryClient.query({
      queryKey: jobLeadKey(id), queryFn: async () => unwrap(await api.GET("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: id } } })),
    });
    setPanel({ lead, ...to });
  };
  // A lead's own address (#/leads?lead=<id>: the companion's Open in HyPlug) opens its panel.
  useEffect(() => {
    let asked = 0;
    const follow = () => {
      const id = hashParam("lead"), pitch = hashParam("pitch");
      if (id) void openSaved(id, hashParam("hr") ? { mode: "hr" } : { mode: "detail", ...(pitch ? { pitch, asked: ++asked } : {}) }).catch(() => undefined);
    };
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
  const filtered = filters.status !== "" || filters.site !== "" || filters.closedToo || filters.favorites;
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => { setFilters({ ...filters, [k]: v }); };
  const fromLinkedIn = filters.site === "linkedin";
  return (
    <>
      <div className="row lead-filters">
        <input aria-label="Search leads" placeholder="Search company, job or place" value={filters.q} onChange={(e) => { set("q", e.target.value); }} />
        <span className="segmented lead-site-filter" role="group" aria-label="Site">
          {SITES.map(([key, label]) => (
            <button key={key || "all"} type="button" className={filters.site === key ? "on" : undefined} aria-pressed={filters.site === key}
              onClick={() => { set("site", key); }}>{label}</button>
          ))}
        </span>
        <select aria-label="Status" value={filters.status} onChange={(e) => { set("status", e.target.value as Filters["status"]); }}>
          <option value="">Any status</option>
          {keysOf(LEAD_STATUS).map((s) => <option key={s} value={s}>{LEAD_STATUS[s]}</option>)}
        </select>
        <button type="button" className={filters.favorites ? "doc-btn lead-fav-filter on" : "doc-btn lead-fav-filter"} aria-pressed={filters.favorites}
          onClick={() => { set("favorites", !filters.favorites); }}>★ My favourites</button>
        <label className="small lead-closed-too"><input type="checkbox" checked={filters.closedToo} onChange={(e) => { set("closedToo", e.target.checked); }} /> Closed too</label>
        {canManage && (
          <span className="row lead-add-buttons">
            <FindNewAds site={filters.site} onFind={(site) => {
              if (site === "linkedin") setFinding({ company: null });
              else setInternet(filters.q.trim());
            }} />
            {!adding && <button type="button" className="lead-save-button" onClick={() => { setAdding(true); }}>+ Save a lead</button>}
          </span>
        )}
      </div>
      {internet !== null && <JobLeadsInternet key={internet} initial={internet} canManage={canManage} canSetUp={permissions.includes("integrations:manage")}
        onClose={() => { setInternet(null); }} />}
      {canManage && finding && <LinkedInJobSearch key={finding.company?.id ?? "any"} canSeeCompanies={permissions.includes("companies:read")}
        company={finding.company} onClose={() => { setFinding(null); }} onOpenLead={(id) => { void openSaved(id); }} />}
      {canManage && adding && <LeadSaveAd onDone={() => { setAdding(false); }} onOpen={(id) => { void openSaved(id); }} />}
      <WithFolders view={folders}>
      <div className={shown ? "leads-layout with-hr" : "leads-layout"}>
        <section className="panel" aria-label="Hiring leads">
          <ErrorMessage error={list.error} />
          {leads?.length === 0 && fromLinkedIn && !filters.favorites && (
            <p className="muted lead-empty-linkedin">
              No leads from LinkedIn{filters.q.trim() ? " match these words" : " yet"}.
              {canManage && " Bring LinkedIn jobs in with Find new ads (above), or open a job ad on LinkedIn and click Save this job ad in the companion's side panel."}
            </p>
          )}
          {leads?.length === 0 && folders.filter && !typed && !filtered && (
            <p className="muted">Nothing in this folder yet: choose leads under All leads, then Add to folder (or drag them onto it).</p>
          )}
          {leads?.length === 0 && !(fromLinkedIn && !filters.favorites) && !(folders.filter && !typed && !filtered) && (
            <p className="muted">
              {typed ? <>None match “{typed}”{filtered ? " with these filters" : ""}.</>
                : <>No leads {filtered ? "here" : "saved"}{filters.favorites ? " among your favourites" : " yet"}.</>}
              {canManage && !typed && !filters.favorites && " Bring some in with Find new ads (above)."}
              {typed && canManage && (
                <button type="button" className="link lead-empty-search" onClick={() => { setInternet(typed); }}>Find “{typed}” on JobStreet</button>
              )}
            </p>
          )}
          <PickBar count={chosen.size} onClear={unchoose}
            shown={{ count: ids.length, more: list.hasNextPage, all: ids.length > 0 && ids.every((id) => chosen.has(id)), onAll: () => { setChosen(new Set(ids)); } }}>
            {folders.actions([...chosen])}
          </PickBar>
          {leads && leads.length > 0 && (
            <div className="lead-table">
              <table {...picking.tableProps} className={canFolders ? "pick-table" : undefined}>
                <thead><tr>
                  <th><span className="visually-hidden">Favourite</span></th><th>Company</th><th>Job</th><th>Where</th><th>Posted</th><th>Status</th>
                  {canFindHR && <th><span className="visually-hidden">Find HR</span></th>}
                </tr></thead>
                <tbody>{leads.map((l) => (
                  <LeadRow key={l.id} lead={l} canManage={canManage} open={shown?.lead.id === l.id ? shown.mode : null} onSaved={savedLead}
                    pick={picking.rowProps(l.id)} drag={folders.drag(l.id, chosen)}
                    onOpen={() => { toggle(l, "detail"); }} onFindHR={canFindHR ? () => { toggle(l, "hr"); } : undefined}
                    onAddCompany={canFindHR ? () => { setPanel({ lead: l, mode: "hr" }); } : undefined} people={people.get(l.id)} />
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
        {shown?.mode === "detail" && <LeadDetail key={`detail-${shown.lead.id}-${String(shown.asked ?? 0)}`} lead={shown.lead} pitch={shown.pitch} canManage={canManage} onClose={closePanel} onSaved={savedLead}
          canSeePeople={permissions.includes("candidates:read")} canCreateJob={canManage && permissions.includes("jobs:create")}
          // Whoever saved it, or an owner or admin (1.181.0).
          canDelete={canManage && (shown.lead.savedBy === meId || permissions.includes("leads.any:delete"))}
          // Not while a LinkedIn search is open: it would replace that search and its jobs not saved yet.
          onFindJobs={canManage && !finding && shown.lead.companyId && permissions.includes("companies:read") ? () => { void findJobsAt(shown.lead); } : undefined}
          onFindHR={canFindHR ? () => { setPanel({ lead: shown.lead, mode: "hr" }); } : undefined} />}
      </div>
      </WithFolders>
    </>
  );
}

/**
 * Find new ads (1.169.0; was Find on LinkedIn and Find on JobStreet): ads not
 * saved yet, on the site the pills show (LinkedIn: the companion's job
 * search; JobStreet: the company's search provider), or, with All, on the
 * site chosen from its menu. The pills only filter the leads saved.
 */
function FindNewAds({ site, onFind }: { site: Site; onFind: (site: "linkedin" | "jobstreet") => void }) {
  const [menu, setMenu] = useState(false);
  const pick = (s: "linkedin" | "jobstreet") => { setMenu(false); onFind(s); };
  // Closed by Esc or a click elsewhere (review of 1.170.1).
  const wrap = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!menu) return undefined;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [menu]);
  if (site) {
    return <button type="button" className="doc-btn lead-find-new" onClick={() => { pick(site); }}>Find new ads on {site === "linkedin" ? "LinkedIn" : "JobStreet"}</button>;
  }
  return (
    <span className="lead-find-new-wrap" ref={wrap}>
      <button type="button" className="doc-btn lead-find-new" aria-expanded={menu} aria-haspopup="menu" onClick={() => { setMenu(!menu); }}>Find new ads ▾</button>
      {menu && (
        <span className="lead-find-menu" role="menu" aria-label="Find new ads on">
          <button type="button" role="menuitem" onClick={() => { pick("linkedin"); }}>On LinkedIn</button>
          <button type="button" role="menuitem" onClick={() => { pick("jobstreet"); }}>On JobStreet</button>
        </span>
      )}
    </span>
  );
}

// Leads: companies that are hiring, as business development leads. One page,
// with tabs: Job leads (the one list, whatever brought each lead in), Lead
// finder (job ads that suit a candidate, from one of their CVs; for those who
// manage leads and may read candidates' CVs) and Sources (the job board feeds
// and careers pages checked every day). The tab is kept in the address
// (#/leads, #/leads/finder?candidate=..., #/leads/sources).
import { useEffect, useState } from "react";

import type { Permission } from "../api/client";
import { JobLeads } from "../components/JobLeads";
import { LeadFinder } from "../components/LeadFinder";
import { canFindLeads } from "../components/leadFinderLabels";
import { LeadSources } from "../components/LeadSources";
import { SectionTabs } from "../components/SectionTabs";
import { hashParam } from "../hashQuery";
import "./leads-page.css";

type Tab = "jobs" | "finder" | "sources";
const TITLE_ID = "leads-title";

const tabOf = (hash: string): Tab => (/^#\/leads\/sources\b/.test(hash) ? "sources" : /^#\/leads\/finder\b/.test(hash) ? "finder" : "jobs");
const HASH: Record<Tab, string> = { jobs: "#/leads", finder: "#/leads/finder", sources: "#/leads/sources" };

export function Leads({ permissions, meId = "" }: { permissions: Permission[]; meId?: string }) {
  const finder = canFindLeads(permissions);
  const [tab, setTab] = useState<Tab>(() => tabOf(window.location.hash));
  // A candidate's page opens Lead finder with them picked (#/leads/finder?candidate=cand_...).
  const [candidateId, setCandidateId] = useState(() => hashParam("candidate"));
  useEffect(() => {
    if (tabOf(window.location.hash) !== tab) window.history.replaceState(null, "", HASH[tab]);
  }, [tab]);
  // The address leads too: the top bar's Leads (#/leads) opens Job leads.
  useEffect(() => {
    const follow = () => { setTab(tabOf(window.location.hash)); setCandidateId(hashParam("candidate")); };
    window.addEventListener("hashchange", follow);
    return () => { window.removeEventListener("hashchange", follow); };
  }, []);
  const shown = tab === "finder" && !finder ? "jobs" : tab;
  return (
    <main className="list-page leads-page">
      <h2 id={TITLE_ID} tabIndex={-1}>Leads</h2>
      <SectionTabs<Tab> name="leads" label="Leads" active={shown} onChange={setTab} sections={[
        { id: "jobs", label: "Job leads", content: <JobLeads permissions={permissions} titleId={TITLE_ID} meId={meId} /> },
        ...(finder ? [{ id: "finder" as const, label: "Lead finder", content: <LeadFinder key={candidateId} permissions={permissions} candidateId={candidateId} /> }] : []),
        { id: "sources", label: "Sources", content: <LeadSources canManage={permissions.includes("leads:manage")} /> },
      ]} />
    </main>
  );
}

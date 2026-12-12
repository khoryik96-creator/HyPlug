// Leads: companies that are hiring, as business development leads. One page,
// with tabs: Job leads (the one list, whatever brought each lead in), Today
// (1.179.0: the morning inbox of fresh leads, best first, with Lead finder for
// one candidate below it, for those who manage leads and may read candidates'
// CVs), Clients and Sources (the job board feeds and careers pages checked
// every day). The tab is kept in the address (#/leads, #/leads/today,
// #/leads/finder?candidate=... opens Today with Lead finder, #/leads/sources).
import { useEffect, useState } from "react";

import type { Permission } from "../api/client";
import { JobLeads } from "../components/JobLeads";
import { LeadClients } from "../components/LeadClients";
import { LeadInbox } from "../components/LeadInbox";
import { LeadSources } from "../components/LeadSources";
import { SectionTabs } from "../components/SectionTabs";
import { hashParam } from "../hashQuery";
import "./leads-page.css";

type Tab = "jobs" | "today" | "clients" | "sources";
const TITLE_ID = "leads-title";

const tabOf = (hash: string): Tab => (/^#\/leads\/sources\b/.test(hash) ? "sources" : /^#\/leads\/(today|finder)\b/.test(hash) ? "today"
  : /^#\/leads\/clients\b/.test(hash) ? "clients" : "jobs");
const HASH: Record<Tab, string> = { jobs: "#/leads", today: "#/leads/today", clients: "#/leads/clients", sources: "#/leads/sources" };

export function Leads({ permissions, meId = "" }: { permissions: Permission[]; meId?: string }) {
  const [tab, setTab] = useState<Tab>(() => tabOf(window.location.hash));
  // A candidate's page opens Today's Lead finder with them picked (#/leads/finder?candidate=cand_...).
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
  // Leads › Clients (1.168.0): the agency's clients, followed to pull their LinkedIn job ads.
  const clients = permissions.includes("companies:read");
  const shown = tab === "clients" && !clients ? "jobs" : tab;
  return (
    <main className="list-page leads-page">
      <h2 id={TITLE_ID} tabIndex={-1}>Leads</h2>
      <SectionTabs<Tab> name="leads" label="Leads" active={shown} onChange={setTab} sections={[
        { id: "jobs", label: "Job leads", content: <JobLeads permissions={permissions} titleId={TITLE_ID} meId={meId} /> },
        { id: "today", label: "Today", content: <LeadInbox key={candidateId} permissions={permissions} candidateId={candidateId} /> },
        ...(clients ? [{ id: "clients" as const, label: "Clients", content: (
          <LeadClients canManage={permissions.includes("leads:manage")} canFolders={permissions.includes("folders:use")}
            onOpenLead={(id) => { window.location.hash = `#/leads?lead=${encodeURIComponent(id)}`; }} />
        ) }] : []),
        { id: "sources", label: "Sources", content: <LeadSources canManage={permissions.includes("leads:manage")} /> },
      ]} />
    </main>
  );
}

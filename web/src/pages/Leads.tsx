// Leads: companies that are hiring, as business development leads. One page,
// with tabs: Job leads (the one list, whatever brought each lead in) and
// Sources (the job board feeds and careers pages checked every day). The tab
// is kept in the address (#/leads, #/leads/sources).
import { useEffect, useState } from "react";

import type { Permission } from "../api/client";
import { JobLeads } from "../components/JobLeads";
import { LeadSources } from "../components/LeadSources";
import { SectionTabs } from "../components/SectionTabs";
import "./leads-page.css";

type Tab = "jobs" | "sources";
const TITLE_ID = "leads-title";

const tabOf = (hash: string): Tab => (/^#\/leads\/sources\b/.test(hash) ? "sources" : "jobs");

export function Leads({ permissions }: { permissions: Permission[] }) {
  const [tab, setTab] = useState<Tab>(() => tabOf(window.location.hash));
  useEffect(() => {
    const hash = tab === "sources" ? "#/leads/sources" : "#/leads";
    if (tabOf(window.location.hash) !== tab) window.history.replaceState(null, "", hash);
  }, [tab]);
  // The address leads too: the top bar's Leads (#/leads) opens Job leads.
  useEffect(() => {
    const follow = () => { setTab(tabOf(window.location.hash)); };
    window.addEventListener("hashchange", follow);
    return () => { window.removeEventListener("hashchange", follow); };
  }, []);
  return (
    <main className="list-page leads-page">
      <h2 id={TITLE_ID} tabIndex={-1}>Leads</h2>
      <SectionTabs<Tab> name="leads" label="Leads" active={tab} onChange={setTab} sections={[
        { id: "jobs", label: "Job leads", content: <JobLeads permissions={permissions} titleId={TITLE_ID} /> },
        { id: "sources", label: "Sources", content: <LeadSources canManage={permissions.includes("leads:manage")} /> },
      ]} />
    </main>
  );
}

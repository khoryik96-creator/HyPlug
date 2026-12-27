// Beside the CV, what is known of its person, in small tabs: Details, Notes,
// Activity and Jobs, each only with its permission. The tab chosen stays from
// person to person. The box to write a note stands under all of them.
import { type ReactNode, useId } from "react";

import type { Permission, Schemas } from "../../api/client";
import { type Section, SectionTabs } from "../../components/SectionTabs";
import { useNotesOf } from "../../components/useNotesOf";
import { SideDetails } from "./SideDetails";
import { SideHappened } from "./SideHappened";
import { SideJobs } from "./SideJobs";
import { SideNotes } from "./SideNotes";
import { useTheirJobs } from "./theirs";
import "./side-panel.css";

export type SideTab = "details" | "notes" | "activity" | "jobs";

export function SidePanel({ candidate: c, permissions, tab, onTab, mayClose }: {
  candidate: Schemas["CandidateSummary"]; permissions: Permission[]; tab: SideTab; onTab: (tab: SideTab) => void;
  /** Whether a part of the page may close: asked when something typed there is not saved. */
  mayClose: (part: Element | null) => boolean;
}) {
  const own = useId(); // two of these can be there: a Candidates page kept behind this one
  const may = (p: Permission) => permissions.includes(p);
  const notes = useNotesOf("candidate", c.id, permissions).data?.items.length;
  const jobs = useTheirJobs(c.id, permissions).live.length;
  const section = (id: SideTab, label: string, content: ReactNode, count?: number): Section<SideTab> => ({ id, label, content, ...(count ? { count } : {}) });
  const sections = [
    section("details", "Details", <SideDetails candidate={c} permissions={permissions} onTab={onTab} />),
    ...(may("notes:read") ? [section("notes", "Notes", <SideNotes candidateId={c.id} permissions={permissions} mayClose={mayClose} />, notes)] : []),
    ...(may("notes.activity:read") || may("pipeline:read") ? [section("activity", "Activity", <SideHappened candidateId={c.id} permissions={permissions} />)] : []),
    ...(may("pipeline:read") ? [section("jobs", "Jobs", <SideJobs candidateId={c.id} permissions={permissions} />, jobs)] : []),
  ];
  return <SectionTabs key={c.id} name={`cvs-side${own}`} label={`About ${c.fullName}`} sections={sections} active={tab} onChange={onTab} />;
}

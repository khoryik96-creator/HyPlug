// Beside a list, what is known of the one open, in small tabs: Details, Notes,
// Activity and, for a candidate, Jobs, each only with its permission. The tab
// chosen stays from one to the next. The box to write a note stands under all
// of them.
import { type ReactNode, useId } from "react";

import type { Permission, Schemas } from "../../../api/client";
import { type Section, SectionTabs } from "../../SectionTabs";
import { useNotesOf } from "../../useNotesOf";
import { SideHappened } from "./SideHappened";
import { SideNotes } from "./SideNotes";
import "./side-panel.css";

export type SideTab = "details" | "notes" | "activity" | "jobs";

export function SideTabs({ kind, id, name, permissions, tab, onTab, mayClose, details, jobs }: {
  kind: Schemas["NoteSubjectType"]; id: string; name: string;
  permissions: Permission[]; tab: SideTab; onTab: (tab: SideTab) => void;
  /** Whether a part of the page may close: asked when something typed there is not saved. */
  mayClose: (part: Element | null) => boolean;
  details: ReactNode;
  /** With their number. */
  jobs?: { content: ReactNode; count: number };
}) {
  const own = useId(); // two of these can be there: a list page kept behind this one
  const may = (p: Permission) => permissions.includes(p);
  const notes = useNotesOf(kind, id, permissions).data?.items.length;
  const section = (key: SideTab, label: string, content: ReactNode, count?: number): Section<SideTab> => ({ id: key, label, content, ...(count ? { count } : {}) });
  const sections = [
    section("details", "Details", details),
    ...(may("notes:read") ? [section("notes", "Notes", <SideNotes kind={kind} id={id} permissions={permissions} mayClose={mayClose} />, notes)] : []),
    ...(may("notes.activity:read") || (kind === "candidate" && may("pipeline:read")) ? [section("activity", "Activity", <SideHappened kind={kind} id={id} permissions={permissions} />)] : []),
    ...(jobs ? [section("jobs", "Jobs", jobs.content, jobs.count)] : []),
  ];
  return <SectionTabs key={id} name={`cvs-side${own}`} label={`About ${name}`} sections={sections} active={tab} onChange={onTab} />;
}

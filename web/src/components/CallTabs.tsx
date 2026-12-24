// A recorded call's note read in Notes and activity: its parts as small tabs
// (the owner's ask, 24 Dec 2026) in place of the Screening calls box that sat
// above the list and of the full call's own row in it. Summary is what the
// call's note says; Salary details the salary given on that call (for who sees
// salaries); Full call the whole call as recorded, with its summary.
import { type KeyboardEvent, type ReactNode, useState } from "react";

import type { Permission, Schemas } from "../api/client";
import { CallSummary } from "./CallSummary";
import { FOLD_AT, Folded, has } from "./callLines";
import { ScreeningSalarySnapshot } from "./ScreeningSalarySnapshot";

type Note = Schemas["Note"];

/** What a call's note has beside its own words: the salary given on the call, and its full call. */
export type CallParts = { salary?: Schemas["ScreeningSalarySnapshot"] | null; salaryRecorded?: boolean; transcript?: Note };
export type CallTab = "summary" | "salary" | "full";

/** The tab a call opens on: its full call when that is what was linked or what alone holds the words searched for. */
export function startTab(parts: CallParts | undefined, body: string, { linkedFull = false, found = "" } = {}): CallTab {
  const t = parts?.transcript;
  if (!t) return "summary";
  return linkedFull || (found !== "" && has(t.body, found) && !has(body, found)) ? "full" : "summary";
}

export function CallTabs({ noteId, parts, summary, summaryLabel = "Summary", start = "summary", found = "", permissions, fullCallActions }: {
  noteId: string; parts: CallParts;
  /** The call's own note, as the reader shows it. */
  summary: ReactNode; summaryLabel?: string; start?: CallTab;
  /** What Activity is searched for (lower case): the full call's fold opens when it holds it. */
  found?: string;
  permissions: readonly Permission[];
  /** The full call's own Delete, kept beside it now it has no row of its own. */
  fullCallActions?: ReactNode;
}) {
  const t = parts.transcript;
  const tabs: { key: CallTab; label: string }[] = [
    { key: "summary", label: summaryLabel },
    ...(parts.salary ? [{ key: "salary" as const, label: "Salary details" }] : []),
    ...(t ? [{ key: "full" as const, label: t.sensitive ? "Full call 🔒" : "Full call" }] : []),
  ];
  const [chosen, setChosen] = useState<CallTab>(start);
  const tab = tabs.some((x) => x.key === chosen) ? chosen : "summary";
  if (tabs.length === 1) return <>{summary}</>;
  const id = (k: CallTab) => `${noteId}-${k}`;
  // The arrow keys move between the tabs, Home and End to the first and last (as tabs are used everywhere).
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex((x) => x.key === tab);
    const to = e.key === "ArrowRight" ? (at + 1) % tabs.length : e.key === "ArrowLeft" ? (at - 1 + tabs.length) % tabs.length
      : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    const next = tabs[to];
    if (!next) return;
    e.preventDefault();
    setChosen(next.key);
    document.getElementById(`${id(next.key)}-tab`)?.focus();
  };
  return (
    <div className="note-call-tabs">
      <div role="tablist" aria-label="The call" className="note-call-tablist" onKeyDown={onKey}>
        {tabs.map((x) => (
          <button key={x.key} type="button" role="tab" id={`${id(x.key)}-tab`} aria-selected={tab === x.key} aria-controls={id(x.key)}
            tabIndex={tab === x.key ? 0 : -1} onClick={() => { setChosen(x.key); }}>{x.label}</button>
        ))}
      </div>
      <div role="tabpanel" id={id(tab)} aria-labelledby={`${id(tab)}-tab`} className="note-call-tabpanel">
        {tab === "summary" && summary}
        {tab === "salary" && parts.salary && <>
          {parts.salaryRecorded && <p className="muted small call-salary-set"><span className="badge placed">Salary updated</span> by this call</p>}
          <ScreeningSalarySnapshot value={parts.salary} />
        </>}
        {tab === "full" && t && <>
          <div className="note-call-full">
            {t.body.length > FOLD_AT
              ? <div className="activity-reader-body"><Folded label="The whole call, as recorded" text={t.body} open={has(t.body, found)} /></div>
              : <p className="pre activity-reader-body">{t.body}</p>}
            {fullCallActions && <span className="note-call-full-actions">{fullCallActions}</span>}
          </div>
          {t.summary && <CallSummary key={t.id} noteId={t.id} summary={t.summary} permissions={permissions} />}
        </>}
      </div>
    </div>
  );
}

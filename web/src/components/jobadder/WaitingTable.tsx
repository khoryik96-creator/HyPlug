// A page of the Waiting list (1.254.0): a row per record with its tick box,
// what it shows, and making it live or leaving it out (or putting it back). A click on the row
// opens it; on its tick box or button, only does that.
import type { ReactNode } from "react";

import { formatDay } from "../../labels";
import { CategoryChip } from "./companyCategories";
import { archiveDay } from "./jobadder";
import { BucketCell, history, type Item, Notes } from "./WaitingBucket";
import { companySlug } from "../linkedinCompany";
import { type Entity, RUN_GOING, type View } from "./waitingQuery";
import type { Selection } from "./WaitingSelection";

const dash = (v: string | null | undefined) => v || "—";
/** A website by its name alone ("northwind.example"). */
const siteName = (url: string | null) => dash(url?.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""));
const day = (at: string | null) => (at ? archiveDay(at) : "—");
/** An email that may wrap after its @, not anywhere. */
const breakable = (email: string | null) => {
  if (!email) return "—";
  const at = email.indexOf("@") + 1; // 0: no @, all after the break
  return <span>{email.slice(0, at)}<wbr />{email.slice(at)}</span>;
};

/** A company's page by its own name in the address ("northwind-trading"), to tell a wrong one at a glance. */
const LinkedinPage = ({ url }: { url: string | null }) => {
  if (!url) return <span className="muted small">None yet</span>;
  return <a href={url} target="_blank" rel="noreferrer" onClick={(e) => { e.stopPropagation(); }}>{decoded(companySlug(url)) ?? "Page"}</a>;
};
const decoded = (slug: string | undefined) => { // LinkedIn writes some letters encoded (%C3%A9)
  try { return slug && decodeURIComponent(slug); } catch { return slug; }
};

const fileCount = (n: number) => (n === 1 ? "1 file" : `${n} files`);
type Column = { head: string; cell: (it: Item) => ReactNode };
const COLUMNS: Record<Entity, Column[]> = {
  companies: [
    { head: "Category and files", cell: (it) => <><CategoryChip category={it.category} />{it.files > 0 && <><br /><span className="muted small">{fileCount(it.files)}</span></>}</> },
    { head: "LinkedIn page", cell: (it) => <LinkedinPage url={it.linkedinUrl} /> },
    { head: "Industry and location", cell: (it) => <>{dash(it.industry)}{it.location && <><br /><span className="muted small">{it.location}</span></>}</> },
    { head: "Website and phone", cell: (it) => <>{siteName(it.website)}{it.phone && <><br /><span className="muted small">{it.phone}</span></>}</> },
  ],
  contacts: [
    { head: "Company", cell: (it) => dash(it.company) },
    { head: "Email and phone", cell: (it) => <>{breakable(it.email)}{it.phone && <><br /><span className="muted small">{it.phone}</span></>}</> },
    { head: "Last active", cell: (it) => <>{it.lastActive ? formatDay(it.lastActive) : "—"}{history(it) && <><br /><span className="muted small">{history(it)}</span></>}</> },
    { head: "Sorted", cell: (it) => <BucketCell item={it} /> },
  ],
  jobs: [
    { head: "Company", cell: (it) => dash(it.company) },
    { head: "Status", cell: (it) => dash(it.status) },
    { head: "Location", cell: (it) => dash(it.location) },
    { head: "Made", cell: (it) => day(it.date) },
  ],
  placements: [
    { head: "Job", cell: (it) => dash(it.job) },
    { head: "Company", cell: (it) => dash(it.company) },
    { head: "Status", cell: (it) => dash(it.status) },
    { head: "Starts", cell: (it) => day(it.date) },
  ],
};
const FIRST_HEAD: Record<Entity, string> = { companies: "Company", contacts: "Contact", jobs: "Job", placements: "Candidate" };

export function WaitingTable({ entity, view, items, selection, busy, running, onOpen, onAct, onMakeLive }: {
  entity: Entity; view: View; items: Item[]; selection: Selection;
  /** A change is on its way, or (running) a run is going: nothing can be changed. */
  busy: boolean; running: boolean;
  onOpen: (it: Item) => void; onAct: (it: Item) => void; onMakeLive: (it: Item) => void;
}) {
  const act = view === "left_out" ? "Put back" : "Leave out";
  const { page } = selection;
  return (
    <table className="jobadder-waiting-table">
      <thead>
        <tr>
          <th className="jobadder-waiting-tick">
            <label><input type="checkbox" aria-label="Select all on this page" checked={page.all} ref={(el) => { if (el) el.indeterminate = page.some; }}
              onChange={(e) => { selection.tick(items.map((it) => it.id), e.target.checked); }} /></label>
          </th>
          <th>{FIRST_HEAD[entity]}</th>
          {COLUMNS[entity].map((c) => <th key={c.head}>{c.head}</th>)}
          <th className="jobadder-waiting-act"><span className="visually-hidden">{view === "waiting" ? "Make live or leave out" : act}</span></th>
        </tr>
      </thead>
      <tbody>
        {items.map((it) => (
          <tr key={it.id} className={selection.has(it.id) ? "ticked" : undefined} onClick={() => { onOpen(it); }}>
            <td className="jobadder-waiting-tick" onClick={(e) => { e.stopPropagation(); }}>
              <label><input type="checkbox" aria-label={`Select ${it.name}`} checked={selection.has(it.id)}
                onChange={(e) => { selection.tick([it.id], e.target.checked); }} /></label>
            </td>
            <td>
              <button type="button" className="link" onClick={(e) => { e.stopPropagation(); onOpen(it); }}>{it.name}</button>
              {it.edited && <> <span className="badge jobadder-edited" title="Its details were changed here. JobAdder’s own record is kept as it was.">Edited</span></>}
              {it.position && <><br /><span className="muted small">{it.position}</span></>}
              {entity !== "companies" && it.files > 0 && <><br /><span className="muted small">{fileCount(it.files)}</span></>}
              <Notes item={it} />
            </td>
            {COLUMNS[entity].map((c) => <td key={c.head} data-head={c.head}>{c.cell(it)}</td>)}
            <td className="jobadder-waiting-act" onClick={(e) => { e.stopPropagation(); }}>
              {view === "waiting" && (
                <button type="button" aria-label={`Make ${it.name} live`} disabled={busy || running || it.stays !== null}
                  title={running ? RUN_GOING : it.stays !== null ? "It would stay in the archive" : undefined} onClick={() => { onMakeLive(it); }}>Make live</button>
              )}
              <button type="button" aria-label={`${act} ${it.name}`} disabled={busy || running} title={running ? RUN_GOING : undefined}
                onClick={() => { onAct(it); }}>{act}</button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

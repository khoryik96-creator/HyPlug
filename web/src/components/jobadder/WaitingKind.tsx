// One kind of the Waiting list (1.254.0): its search (name or email),
// contacts by bucket with why each is there, which would stay in the
// archive, 50 a page, and a record's details on a click.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type SyntheticEvent, useState } from "react";

import { formatDay } from "../../labels";
import { ErrorMessage } from "../ErrorMessage";
import { BUCKET, BUCKETS } from "./buckets";
import { BucketCell, history, type Item, Notes } from "./WaitingBucket";
import { archiveDay } from "./jobadder";
import { type Entity, ENTITY_LABEL, type WaitingFilter, waitingKey, waitingQuery } from "./waitingQuery";
import { WaitingDetails } from "./WaitingDetails";

const PAGE = 50;

const SEARCH_HINT: Record<Entity, string> = {
  companies: "Search companies by name", contacts: "Search contacts by name or email",
  jobs: "Search jobs by title or company", placements: "Search placements by candidate, job or company",
};

const dash = (v: string | null | undefined) => v || "—";
const day = (at: string | null) => (at ? archiveDay(at) : "—");
/** An email that may wrap after its @, not anywhere. */
const breakable = (email: string | null) => {
  if (!email) return "—";
  const at = email.indexOf("@") + 1; // 0: no @, all after the break
  return <span>{email.slice(0, at)}<wbr />{email.slice(at)}</span>;
};

type Column = { head: string; cell: (it: Item) => ReactNode };
const COLUMNS: Record<Entity, Column[]> = {
  companies: [
    { head: "Industry", cell: (it) => dash(it.industry) },
    { head: "Location", cell: (it) => dash(it.location) },
    { head: "Website", cell: (it) => dash(it.website) },
    { head: "Phone", cell: (it) => dash(it.phone) },
  ],
  contacts: [
    { head: "Company", cell: (it) => dash(it.company) },
    { head: "Email and phone", cell: (it) => <>{breakable(it.email)}{it.phone && <><br /><span className="muted small">{it.phone}</span></>}</> },
    { head: "Last active", cell: (it) => (it.lastActive ? formatDay(it.lastActive) : "—") },
    { head: "Jobs and placements", cell: (it) => history(it) || "—" },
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

export function WaitingKind({ entity }: { entity: Entity }) {
  const client = useQueryClient();
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [bucket, setBucket] = useState<WaitingFilter>("");
  const [after, setAfter] = useState(0);
  const [open, setOpen] = useState<Item | null>(null);
  const list = useQuery({ ...waitingQuery(entity, bucket, q, after), placeholderData: keepPreviousData });
  const search = (e: SyntheticEvent) => { e.preventDefault(); setQ(typed.trim()); setAfter(0); };
  const filter = (b: WaitingFilter) => { setBucket(b); setAfter(0); };
  const l = list.data;
  const loading = list.isPlaceholderData; // the rows shown are still those asked for before
  const filters: { id: WaitingFilter; label: string; count: number | undefined }[] = [
    { id: "", label: "All", count: l?.counts.contacts },
    ...BUCKETS.map((b) => ({ id: b, label: BUCKET[b].label, count: l?.buckets[b] })),
    { id: "unsorted", label: "Not sorted yet", count: l?.buckets.unsorted },
  ];
  return (
    <div className="jobadder-waiting-kind">
      {entity === "contacts" && (
        <div className="jobadder-waiting-buckets" role="group" aria-label="Contacts by bucket">
          {filters.map((f) => (
            <button key={f.id || "all"} type="button" aria-pressed={bucket === f.id} title={f.id && f.id !== "unsorted" ? BUCKET[f.id].hint : undefined}
              onClick={() => { filter(f.id); }}>
              {f.label} <span className="count-chip">{f.count ?? "…"}</span>
            </button>
          ))}
        </div>
      )}
      <form className="jobadder-waiting-search" role="search" onSubmit={search}>
        <input type="search" aria-label={SEARCH_HINT[entity]} placeholder={SEARCH_HINT[entity]} value={typed} maxLength={200}
          onChange={(e) => { setTyped(e.target.value); if (!e.target.value) { setQ(""); setAfter(0); } }} />
        <button type="submit">Search</button>
      </form>
      <ErrorMessage error={list.error} />
      {list.isPending && <p className="muted">Loading…</p>}
      {l && (l.items.length === 0 ? loading ? <p className="muted">Loading…</p> : (
        after > 0 ? ( // fewer wait now than when this page was asked for (a Make live ran)
          <p className="muted">Nothing more here. <button type="button" className="link"
            onClick={() => { setAfter(0); void client.invalidateQueries({ queryKey: waitingKey }); }}>Back to the first page</button></p>
        ) : <p className="muted">{q ? `No ${ENTITY_LABEL[entity].toLowerCase()} waiting match “${q}”.` : `No ${ENTITY_LABEL[entity].toLowerCase()} waiting here.`}</p>
      ) : (
        <>
          {/* Another page, bucket or search starts at its first row, not where the last one was scrolled to. */}
          <div key={`${bucket}|${after}|${q}`} className={loading ? "table-scroll loading" : "table-scroll"} aria-busy={loading}>
            <table className="jobadder-waiting-table">
              <thead><tr><th>{FIRST_HEAD[entity]}</th>{COLUMNS[entity].map((c) => <th key={c.head}>{c.head}</th>)}</tr></thead>
              <tbody>
                {l.items.map((it) => (
                  <tr key={it.id} onClick={() => { setOpen(it); }}>
                    <td>
                      <button type="button" className="link" onClick={(e) => { e.stopPropagation(); setOpen(it); }}>{it.name}</button>
                      {it.position && <><br /><span className="muted small">{it.position}</span></>}
                      <Notes item={it} />
                    </td>
                    {COLUMNS[entity].map((c) => <td key={c.head}>{c.cell(it)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="jobadder-waiting-pages">
            <span className="muted small" role="status">{loading ? "Loading…" : `${after + 1}–${after + l.items.length} of ${l.matched}`}</span>
            <button type="button" disabled={after === 0} onClick={() => { setAfter(Math.max(0, after - PAGE)); }}>Previous</button>
            <button type="button" disabled={l.next === null} aria-disabled={loading} onClick={() => { if (l.next !== null && !loading) setAfter(l.next); }}>Next</button>
          </div>
        </>
      ))}
      {open && <WaitingDetails item={open} onClose={() => { setOpen(null); }} />}
    </div>
  );
}

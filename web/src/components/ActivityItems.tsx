// What is behind one activity or performance number: the calls, CVs sent,
// interviews, placements or moves into a stage category themselves, newest
// first, opened under the number on the dashboard (option B) or in the
// Performance report. Names open the record.
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { type ActivityRange, rangeQuery } from "./ActivityRange";
import { formatDay, formatMoney } from "../labels";
import { ErrorMessage } from "./ErrorMessage";

type Item = Schemas["ActivityItem"];
type Record = Schemas["ActivityRecord"];

const HREF: { [K in Record["type"]]: string } = { candidate: "#/candidates/", contact: "#/contacts/", company: "#/companies/", job: "#/jobs/" };

const KIND: { [kind: string]: [string, string] } = {
  screening: ["☎ Screening", "k-call"], reference: ["✓ Reference check", "k-ref"], call: ["✎ Call", "k-note"],
  bd_call: ["☎ Business development", "k-call"], update_call: ["☎ Update call", "k-call"],
  internal_interview: ["◉ Internal interview", "k-ref"], client_meeting: ["◉ Client meeting", "k-call"],
  submitted: ["→ Submitted", "k-ref"], emailed: ["✉ Emailed", "k-call"], both: ["→ Submitted · ✉ Emailed", "k-call"],
};

/**
 * "Today 10:42", "Tue 1 Dec 16:30", or the day alone. A day (dayOnly) comes
 * as midnight UTC and is that date wherever the viewer is.
 */
export function shortWhen(iso: string, dayOnly = false): string {
  const d = new Date(iso);
  const timeZone = dayOnly ? "UTC" : undefined;
  const ymd = (t: Date, zone?: string) => t.toLocaleDateString("en-CA", { timeZone: zone });
  const day = ymd(d, timeZone) === ymd(new Date())
    ? "Today"
    : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone });
  return dayOnly ? day : `${day} ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

function Named({ record, hidden = "Not visible to you" }: { record: Record | null; hidden?: string }) {
  if (!record) return <span className="muted">{hidden}</span>;
  return (
    <>
      <a className="name" href={HREF[record.type] + record.id}>{record.name}</a>
      {record.detail && <span className="sub">{record.detail}</span>}
    </>
  );
}

function Kind({ kind }: { kind: string | null }) {
  if (!kind) return null;
  const [label, tone] = KIND[kind] ?? [kind, "k-note"];
  return <span className={`chip ${tone}`}>{label}</span>;
}

/** Who did it; for a meeting or interview several joined, with the others credited too (1.155.0). */
function Who({ by, with: others = [] }: { by: Item["by"]; with?: Item["with"] }) {
  if (!by) return <span className="muted">No one credited</span>;
  const initials = by.name.split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase();
  return (
    <span className="who"><span className="av" aria-hidden="true">{initials}</span>
      {others.length > 0 ? <span>{by.name}<span className="sub">with {others.map((p) => p.name).join(", ")}</span></span> : by.name}
    </span>
  );
}

interface Column { title: string; cell: (it: Item) => ReactNode }

/**
 * The columns for each activity: calls name whoever was called; the rest are
 * about a candidate on a job. fees: placements show their fee.
 */
function columnsOf(activity: string, fees = false): Column[] {
  const who: Column = { title: "Who", cell: (it) => <Who by={it.by} with={it.with} /> };
  const candidate: Column = { title: "Candidate", cell: (it) => <Named record={it.subject} /> };
  const job: Column = { title: "Job", cell: (it) => it.job ? <Named record={it.job} /> : <span className="muted">—</span> };
  const at = (title: string): Column => ({ title, cell: (it) => shortWhen(it.at, it.dayOnly) });
  switch (activity) {
    case "calls":
    case "clientCalls":
      return [{ title: "Called", cell: (it) => <Named record={it.subject} /> }, at("When"), { title: "Kind", cell: (it) => <Kind kind={it.kind} /> }, who];
    case "internalInterviews":
      return [{ ...candidate, title: "Interviewed" }, at("When"), who];
    case "clientMeetings":
      return [{ title: "Met", cell: (it) => <Named record={it.subject} /> }, at("When"), who];
    case "cvsSent":
      return [candidate, job, at("Sent"), { title: "How", cell: (it) => <Kind kind={it.kind} /> }, who];
    case "interviews":
      return [candidate, job, { title: "Interview", cell: (it) => it.interviewAt ? shortWhen(it.interviewAt) : "—" }, at("Arranged"), who];
    case "placements": {
      const fee: Column = { title: "Fee", cell: (it) => it.fee ? formatMoney(it.fee.amount, it.fee.currency) : "–" };
      return [candidate, job, { title: "Starts", cell: (it) => it.startDate ? formatDay(it.startDate) : "—" }, ...(fees ? [fee] : []), at("Recorded"), who];
    }
    default:
      return [candidate, job, at("Moved"), who];
  }
}

/** A list behind a number, as fetched: its items (the newest) and how many there are. */
export function ItemsList({ id, label, activity, data, error, pending }: {
  id: string; label: string; activity: string; data?: { total: number; items: Item[] }; error: unknown; pending: boolean;
}) {
  const columns = columnsOf(activity, data?.items.some((it) => it.fee !== null));
  return (
    <div className="activity-items" id={id} role="region" aria-label={label}>
      <ErrorMessage error={error} />
      {pending && <p className="muted small">Loading…</p>}
      {data && data.items.length === 0 && <p className="muted">Nothing yet in this period.</p>}
      {data && data.items.length > 0 && (
        <div className="table-scroll"><table>
          <thead><tr>{columns.map((c) => <th key={c.title}>{c.title}</th>)}</tr></thead>
          <tbody>
            {data.items.map((it, i) => (
              <tr key={`${it.at}-${String(i)}`}>{columns.map((c) => <td key={c.title}>{c.cell(it)}</td>)}</tr>
            ))}
          </tbody>
        </table></div>
      )}
      {data && data.total > data.items.length && <p className="muted small">The newest {data.items.length} of {data.total}.</p>}
    </div>
  );
}

/**
 * The list behind one activity number in a week, a month or a range of days:
 * userId's, or everyone's the user may see when left out.
 */
export function ActivityItems({ id, range, activity, label, userId }: {
  id: string; range: ActivityRange; activity: string; label: string; userId?: string;
}) {
  const items = useQuery({
    queryKey: ["reports", "activity", rangeQuery(range), "items", activity, userId ?? "everyone"],
    queryFn: async () => unwrap(await api.GET("/v1/reports/activity/items", {
      params: { query: { ...rangeQuery(range), activity, ...(userId ? { userId } : {}) } },
    })),
  });
  return <ItemsList id={id} label={label} activity={activity} data={items.data} error={items.error} pending={items.isPending} />;
}

/**
 * The list behind one performance number over from..to (a period's, or the
 * whole range's): users' (the whole team's when none), counted as the report
 * counts it.
 */
export function PerformanceItems({ id, label, metric, from, to, users }: {
  id: string; label: string; metric: string; from: string; to: string; users: string[];
}) {
  const items = useQuery({
    queryKey: ["reports", "performance", "items", metric, from, to, users],
    queryFn: async () => unwrap(await api.GET("/v1/reports/performance/items", {
      params: { query: { metric, from, to, user: users.length ? users : undefined } },
    })),
  });
  return <ItemsList id={id} label={label} activity={metric} data={items.data} error={items.error} pending={items.isPending} />;
}

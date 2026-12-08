// What is behind one activity number: the calls, CVs sent, interviews,
// placements or moves into a stage category themselves, newest first, opened
// under the number on the dashboard (option B). Names open the record.
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { formatDay } from "../labels";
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

function Who({ by }: { by: Item["by"] }) {
  const initials = by.name.split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase();
  return <span className="who"><span className="av" aria-hidden="true">{initials}</span>{by.name}</span>;
}

interface Column { title: string; cell: (it: Item) => ReactNode }

/** The columns for each activity: calls name whoever was called; the rest are about a candidate on a job. */
function columnsOf(activity: string): Column[] {
  const who: Column = { title: "Who", cell: (it) => <Who by={it.by} /> };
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
    case "placements":
      return [candidate, job, { title: "Starts", cell: (it) => it.startDate ? formatDay(it.startDate) : "—" }, at("Recorded"), who];
    default:
      return [candidate, job, at("Moved"), who];
  }
}

/**
 * The list behind one activity number in a week or month: userId's, or
 * everyone's the user may see when left out.
 */
export function ActivityItems({ id, period, activity, label, userId }: {
  id: string; period: Schemas["ActivityPeriod"]; activity: string; label: string; userId?: string;
}) {
  const items = useQuery({
    queryKey: ["reports", "activity", period, "items", activity, userId ?? "everyone"],
    queryFn: async () => unwrap(await api.GET("/v1/reports/activity/items", { params: { query: { period, activity, ...(userId ? { userId } : {}) } } })),
  });
  const columns = columnsOf(activity);
  const data = items.data;
  return (
    <div className="activity-items" id={id} role="region" aria-label={label}>
      <ErrorMessage error={items.error} />
      {items.isPending && <p className="muted small">Loading…</p>}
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

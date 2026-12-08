// The Performance report's table: each period's numbers and the total. Every
// number opens the list behind it (PerformanceItems), right under the table;
// a 0 is just a 0.
import type { ReactNode } from "react";

import type { Schemas } from "../api/client";
import { formatDay, formatMoney } from "../labels";

type Grain = Schemas["PerformanceGrain"];
type Row = Schemas["PerformanceRow"];

export const GRAINS: [Grain, string][] = [["week", "Week"], ["month", "Month"], ["quarter", "Quarter"], ["year", "Year"]];

/** What a period is called: "Nov 2026", "Q4 2026", "2026", or the week's first day. */
export function periodLabel(grain: Grain, from: string): string {
  const d = new Date(`${from}T00:00:00Z`);
  const y = String(d.getUTCFullYear());
  if (grain === "year") return y;
  if (grain === "quarter") return `Q${String(Math.floor(d.getUTCMonth() / 3) + 1)} ${y}`;
  if (grain === "month") return d.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  return `Week of ${formatDay(from)}`;
}

export const money = (fees: Row["fees"]) => fees.map((f) => formatMoney(f.amount, f.currency)).join(" · ") || "–";

/**
 * The list open under the numbers: which number (key, and name: "Jan 2026, CVs sent"),
 * over which days, of what.
 */
export interface Open { key: string; name: string; from: string; to: string; metric: string; label: string; where: "cards" | "table" }

/**
 * How a number opens and closes its list, and finds its button again (to give
 * it the focus back). busy: the numbers shown are an older report's, while the
 * new one loads; they open nothing.
 */
export interface Opener {
  listId: string;
  open: Open | null;
  busy: boolean;
  toggle: (o: Open) => void;
  register: (key: string, el: HTMLButtonElement | null) => void;
}

/**
 * A number that opens its list: a button while there is something behind it;
 * with nothing, just the number (in a div of class still, when given). label:
 * the button's name when its text alone does not say what it counts.
 */
export function OpenButton({ o, opener, className, empty, still, label, children }: {
  o: Open; opener: Opener; className: string; empty: boolean; still?: string; label?: string; children: ReactNode;
}) {
  if (empty) return still ? <div className={still}>{children}</div> : <>{children}</>;
  const shown = opener.open?.key === o.key;
  return (
    <button type="button" className={className} aria-expanded={shown} aria-controls={shown ? opener.listId : undefined}
      aria-label={label} title={shown ? "Hide the list" : `See the list: ${o.name}`} disabled={opener.busy}
      ref={(el) => { opener.register(o.key, el); }} onClick={() => { opener.toggle(o); }}>
      {children}
    </button>
  );
}

interface Column { title: string; metric: string; value: (r: Row) => number; text?: (r: Row) => string; nowrap?: boolean }

/** The table's numbers, in order: billings (unless hidden), placements, calls, CVs sent, then each stage category. */
function columnsOf(p: Schemas["Performance"], cats: { key: string; label: string }[]): Column[] {
  const out: Column[] = [];
  if (!p.feesHidden) out.push({ title: "Billings", metric: "placements", value: (r) => r.fees.length, text: (r) => money(r.fees), nowrap: true });
  out.push(
    { title: "Placements", metric: "placements", value: (r) => r.placements },
    { title: "Candidate calls", metric: "calls", value: (r) => r.calls },
    { title: "Client calls", metric: "clientCalls", value: (r) => r.clientCalls },
    { title: "Client meetings", metric: "clientMeetings", value: (r) => r.clientMeetings },
    { title: "Internal interviews", metric: "internalInterviews", value: (r) => r.internalInterviews },
    { title: "CVs sent", metric: "cvsSent", value: (r) => r.cvsSent },
    ...cats.map((c) => ({ title: c.label, metric: `category:${c.key}`, value: (r: Row) => r.categories[c.key] ?? 0 })),
  );
  return out;
}

/**
 * Each period's numbers and the total's (totalName). A period's list is over
 * its own days; the total's over the whole range the server worked out.
 */
export function PerformanceTable({ p, cats, totalName, opener }: {
  p: Schemas["Performance"]; cats: { key: string; label: string }[]; totalName: string; opener: Opener;
}) {
  const columns = columnsOf(p, cats);
  return (
    <div className="table-scroll"><table className="performance-table">
      <thead><tr>
        <th>{GRAINS.find(([g]) => g === p.grain)?.[1]}</th>
        {columns.map((c) => <th key={`${c.metric}|${c.title}`}>{c.title}</th>)}
      </tr></thead>
      <tbody>
        {[...p.rows, p.total].map((r, i) => {
          const total = i === p.rows.length;
          const name = total ? totalName : periodLabel(p.grain, r.from);
          const [from, to] = total ? [p.from, p.to] : [r.from, r.to];
          return (
            <tr key={total ? "total" : r.from} className={total ? "total" : undefined}>
              <td>{name}</td>
              {columns.map((c) => {
                const o: Open = {
                  key: `table|${total ? "total" : "row"}|${from}|${to}|${c.metric}|${c.title}`, name: `${name}, ${c.title}`,
                  from, to, metric: c.metric, label: `${name}: ${c.title} list`, where: "table",
                };
                const text = c.text ? c.text(r) : String(c.value(r));
                return (
                  <td key={`${c.metric}|${c.title}`} className={c.nowrap ? "nowrap" : undefined}>
                    <OpenButton o={o} opener={opener} className="activity-cell" empty={c.value(r) === 0} label={`${o.name}: ${text}`}>{text}</OpenButton>
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table></div>
  );
}

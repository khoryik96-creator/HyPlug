// Activity against targets: calls with candidates and with clients, client
// meetings, internal interviews, CVs sent to clients, interviews arranged and placements, this
// week or this month. A recruiter sees their own; owners and admins see
// everyone's (the Reports page) or their own (the dashboard). Each number
// opens the list behind it.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { ActivityItems } from "./ActivityItems";
import { type ActivityRange, ActivityRangeBar, rangeQuery, todayHere } from "./ActivityRange";
import { ErrorMessage } from "./ErrorMessage";
import { type People, PeoplePicker } from "./PeoplePicker";
import { targetCategories, useStageCategories } from "./stages/categories";

type Counts = Schemas["ActivityCounts"];
type Goal = Schemas["ActivityGoal"];

type Activity = Exclude<keyof Counts, "categories">;

export const ACTIVITIES: [Activity, string][] = [
  ["calls", "Candidate calls"], ["clientCalls", "Client calls"], ["clientMeetings", "Client meetings"], ["internalInterviews", "Internal interviews"],
  ["cvsSent", "CVs sent"], ["interviews", "Interviews arranged"], ["placements", "Placements"],
];

export const activityKey = (range: ActivityRange) => ["reports", "activity", rangeQuery(range)];

/** "3 of 20" and how far along (0 to 100), or just "3" without a target. */
export function progress(done: number, target: number | null | undefined): { text: string; percent: number | null } {
  if (target === null || target === undefined) return { text: String(done), percent: null };
  if (target === 0) return { text: `${String(done)} of 0`, percent: 100 };
  return { text: `${String(done)} of ${String(target)}`, percent: Math.min(100, Math.round((done * 100) / target)) };
}

function Meter({ label, done, target, bare = false }: { label: string; done: number; target: number | null | undefined; bare?: boolean }) {
  const p = progress(done, target);
  return (
    <span className="meter-cell">
      {!bare && <span>{p.text}</span>}
      {p.percent !== null && (
        <span className={p.percent >= 100 ? "meter met" : "meter"} role="meter" aria-label={label}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent}>
          <span style={{ width: `${String(p.percent)}%` }} />
        </span>
      )}
    </span>
  );
}

const goalOf = (row: Schemas["ActivityRow"]): Goal | null => row.target;

/** One thing counted against a target: an activity, or moves into a stage category. */
interface Measure { key: string; label: string; done: (r: Schemas["ActivityRow"]) => number; target: (r: Schemas["ActivityRow"]) => number | null | undefined }

/** The activities, then each stage category someone shown has a target for. */
export function measuresOf(rows: Schemas["ActivityRow"][], cats: Schemas["StageCategory"][]): Measure[] {
  const out: Measure[] = ACTIVITIES.map(([k, label]) => ({ key: k, label, done: (r) => r.done[k], target: (r) => goalOf(r)?.[k] }));
  for (const c of targetCategories(cats)) {
    if (!rows.some((r) => goalOf(r)?.categories?.[c.key] !== undefined)) continue;
    out.push({ key: "category:" + c.key, label: c.label, done: (r) => r.done.categories[c.key] ?? 0, target: (r) => goalOf(r)?.categories?.[c.key] });
  }
  return out;
}

/**
 * Several people's activity added up, with their targets added up (null
 * where none of them has one). A meeting or interview several of them joined
 * (shared, 1.155.0) is in each one's numbers, and counts once here.
 */
export function sumRows(rows: Schemas["ActivityRow"][], userName: string, shared: Schemas["SharedActivity"][] = []): Schemas["ActivityRow"] {
  const done: Counts = { calls: 0, clientCalls: 0, clientMeetings: 0, internalInterviews: 0, cvsSent: 0, interviews: 0, placements: 0, categories: {} };
  const target: Goal = { calls: null, clientCalls: null, clientMeetings: null, internalInterviews: null, cvsSent: null, interviews: null, placements: null };
  const add = (a: number | null | undefined, b: number | null | undefined) => (b === null || b === undefined ? a ?? null : (a ?? 0) + b);
  for (const r of rows) {
    for (const [k] of ACTIVITIES) {
      done[k] += r.done[k];
      target[k] = add(target[k], r.target?.[k]);
    }
    for (const [key, n] of Object.entries(r.done.categories)) done.categories[key] = (done.categories[key] ?? 0) + n;
    for (const [key, n] of Object.entries(r.target?.categories ?? {})) target.categories = { ...target.categories, [key]: (target.categories?.[key] ?? 0) + n };
  }
  for (const sh of shared) {
    const among = rows.filter((r) => sh.userIds.includes(r.userId)).length;
    if (among > 1) done[sh.activity] -= among - 1;
  }
  const any = rows.some((r) => r.target !== null);
  return { userId: "total", userName, done, target: any ? target : null };
}

/** Choosing whose activity in the panel itself (1.176.0): yourself, someone, several people or the whole team. */
export interface Chooser { everyone: { id: string; name: string }[]; meId?: string; onChange: (p: People) => void }

/**
 * A panel of activity against targets. people chooses whose: one person
 * (cards), several (a row each and their total), or the whole team (its
 * total); onlyUser is one person. Without either, everyone listed. chooser
 * changes whose from the panel. Its days: a week or month (stepped with ‹ and
 * ›) or a range of days of your own, which has no targets.
 */
export function ActivityProgress({ onlyUser, people, title = "Activity against targets", chooser }: {
  onlyUser?: string; people?: People; title?: string; chooser?: Chooser;
}) {
  const chosen: People | undefined = people ?? (onlyUser ? [onlyUser] : undefined);
  const [range, setRange] = useState<ActivityRange>(() => ({ period: "week", day: todayHere() }));
  const [open, setOpen] = useState<string | null>(null); // the number whose list is open
  const [cell, setCell] = useState<{ userId: string; key: string } | null>(null); // in the table: whose number is open
  const listId = useId();
  const activity = useQuery({
    queryKey: activityKey(range),
    queryFn: async () => unwrap(await api.GET("/v1/reports/activity", { params: { query: rangeQuery(range) } })),
    placeholderData: keepPreviousData, // the last numbers stay while the next week's load
  });
  const a = activity.data;
  const all = a?.rows ?? [];
  const rows = chosen === undefined || chosen === "team" ? all : all.filter((r) => chosen.includes(r.userId));
  const single = rows.length === 1 && (chosen !== undefined || !a?.team);
  // The team's total once there is something to add up (not zeros while loading or on an error).
  const me = chosen === "team" ? (a ? sumRows(all, "Whole team", a.shared) : undefined) : single ? rows[0] : undefined;
  const total = Array.isArray(chosen) && rows.length > 1 ? sumRows(rows, "Together", a?.shared) : undefined;
  const measures = measuresOf(rows, useStageCategories().data?.items ?? []);
  const custom = range.period === "custom";
  return (
    <section className="panel" aria-label={title}>
      <div className="row spread activity-head">
        <h3>{title}</h3>
        <div className="activity-head-tools">
          {chooser && chosen !== undefined && <PeoplePicker people={chosen} onChange={chooser.onChange} everyone={chooser.everyone} meId={chooser.meId} />}
          <ActivityRangeBar range={range} onChange={setRange} shown={a ? { from: a.from, to: a.to } : undefined} />
        </div>
      </div>
      <ErrorMessage error={activity.error} />
      {me && (
        <div className="activity-cards">
          {measures.map(({ key, label, done, target: targetOf }) => {
            const target = targetOf(me);
            const shown = open === key;
            return (
              <button type="button" className="activity-card" key={key} aria-expanded={shown} aria-controls={shown ? listId : undefined}
                title={shown ? "Hide the list" : `See the ${label.toLowerCase()}`} onClick={() => { setOpen(shown ? null : key); }}>
                <span className="kpi-label">{label}<span className="card-chevron" aria-hidden="true">{shown ? "⌃" : "⌄"}</span></span>
                <strong>{done(me)}</strong>
                <Meter label={`${label}: progress`} done={done(me)} target={target} bare />
                <small className="muted">{target === null || target === undefined ? (custom ? "No target" : "No target set") : `of ${String(target)}`}</small>
              </button>
            );
          })}
        </div>
      )}
      {me && open && measures.some((m) => m.key === open) && (
        <ActivityItems id={listId} range={range} label={`${measures.find((m) => m.key === open)?.label ?? ""} list`}
          activity={open} userId={me.userId === "total" ? undefined : me.userId} />
      )}
      {!me && rows.length > 0 && (
        <div className="table-scroll"><table>
          <thead><tr><th>Who</th>{measures.map(({ key, label }) => <th key={key}>{label}</th>)}</tr></thead>
          <tbody>
            {[...rows, ...(total ? [total] : [])].map((r) => (
              <tr key={r.userId} className={r === total ? "total" : undefined}>
                <td>{r.userName}</td>
                {measures.map(({ key, label, done, target }) => {
                  const meter = <Meter label={`${r.userName}, ${label}: progress`} done={done(r)} target={target(r)} />;
                  // Several people's total has no one list: only a person's number opens.
                  if (r === total) return <td key={key}>{meter}</td>;
                  const shown = cell?.userId === r.userId && cell.key === key;
                  return (
                    <td key={key}>
                      <button type="button" className="activity-cell" aria-expanded={shown} aria-controls={shown ? listId : undefined}
                        title={shown ? "Hide the list" : `See ${r.userName}'s ${label.toLowerCase()}`}
                        onClick={() => { setCell(shown ? null : { userId: r.userId, key }); }}>{meter}</button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {!me && cell && rows.some((r) => r.userId === cell.userId) && measures.some((m) => m.key === cell.key) && (
        <ActivityItems id={listId} range={range}
          label={`${rows.find((r) => r.userId === cell.userId)?.userName ?? ""}: ${measures.find((m) => m.key === cell.key)?.label ?? ""} list`}
          activity={cell.key} userId={cell.userId} />
      )}
      {a && !me && rows.length === 0 && <p className="muted">Nobody to show.</p>}
      {custom && <p className="muted small">Targets are for a week or a month: these days of your own have none.</p>}
      {!custom && a?.rows.every((r) => r.target === null) && (
        <p className="muted small">No targets are set yet: owners and admins set them in Settings, Targets &amp; forecast.</p>
      )}
    </section>
  );
}

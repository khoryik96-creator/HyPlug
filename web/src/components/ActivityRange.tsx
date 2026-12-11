// Which days the activity panel counts (1.176.0): a week or a month, stepped
// back and forward with ‹ and ›, or a range of days of your own.
import { useState } from "react";

import { formatDay } from "../labels";
import "./activity-range.css";

/**
 * A week or month by any day in it (YYYY-MM-DD; none: this one, by the
 * server's today in the company's time zone), or a range of days of your own.
 */
export type ActivityRange = { period: "week" | "month"; day?: string } | { period: "custom"; from: string; to: string };

/** Today on this computer, YYYY-MM-DD. */
export const todayHere = () => new Date().toLocaleDateString("en-CA");

const parse = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
};
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The report's query for a range. Pure: unit tested. */
export function rangeQuery(r: ActivityRange): { period?: "week" | "month"; day?: string; from?: string; to?: string } {
  if (r.period === "custom") return { from: r.from, to: r.to };
  return r.day ? { period: r.period, day: r.day } : { period: r.period };
}

/**
 * The week or month before (-1) or after (1): a week is seven days, a month the
 * calendar's. From is a day of the one shown when the range names none (this one). Pure: unit tested.
 */
export function stepRange(r: ActivityRange, by: 1 | -1, from = todayHere()): ActivityRange {
  if (r.period === "custom") return r;
  const d = parse(r.day ?? from);
  if (r.period === "week") d.setUTCDate(d.getUTCDate() + 7 * by);
  else d.setUTCMonth(d.getUTCMonth() + by, 1); // the 1st: 31 January plus a month is February, not March
  return { period: r.period, day: iso(d) };
}

/** Whether a range of one's own is one the report takes: both days, in order, at most a year (366 days). Pure: unit tested. */
export function validRange(from: string, to: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return false;
  return (parse(to).getTime() - parse(from).getTime()) / 86_400_000 < 366;
}

/**
 * Week, Month or Custom; ‹ and › a week (or month) at a time, with the days
 * counted between them and a way back to this one; for Custom, its two days.
 * shown: the days the report counted (its from and to).
 */
export function ActivityRangeBar({ range, onChange, shown }: {
  range: ActivityRange; onChange: (r: ActivityRange) => void; shown?: { from: string; to: string };
}) {
  const today = todayHere();
  const [from, setFrom] = useState(range.period === "custom" ? range.from : shown?.from ?? today);
  const [to, setTo] = useState(range.period === "custom" ? range.to : shown?.to ?? today);
  const pick = (period: ActivityRange["period"]) => {
    if (period === "custom") {
      // The days on screen, to change from.
      const start = shown?.from ?? today, end = shown?.to ?? today;
      setFrom(start); setTo(end);
      onChange({ period, from: start, to: end });
    } else {
      // The same days, by week or month (this one, after Custom).
      onChange(range.period === "custom" || !range.day ? { period } : { period, day: range.day });
    }
  };
  const setDays = (f: string, t: string) => {
    setFrom(f); setTo(t);
    if (validRange(f, t)) onChange({ period: "custom", from: f, to: t });
  };
  const away = range.period !== "custom" && range.day !== undefined && shown !== undefined && (today < shown.from || today > shown.to);
  const unit = range.period === "month" ? "month" : "week";
  return (
    <div className="activity-range">
      <div className="row" role="group" aria-label="Activity period">
        {(["week", "month", "custom"] as const).map((p) => (
          <button key={p} type="button" className="choice-pill" aria-pressed={range.period === p} onClick={() => { pick(p); }}>
            {p === "week" ? "Week" : p === "month" ? "Month" : "Custom"}
          </button>
        ))}
      </div>
      {range.period === "custom" ? (
        <div className="row activity-range-days">
          <label>From <input type="date" value={from} max={to || undefined} onChange={(e) => { setDays(e.target.value, to); }} /></label>
          <label>To <input type="date" value={to} min={from || undefined} onChange={(e) => { setDays(from, e.target.value); }} /></label>
          {!validRange(from, to) && <span className="activity-range-error" role="alert">Choose a start before the end, at most a year apart.</span>}
        </div>
      ) : (
        <div className="row activity-range-step">
          <button type="button" className="activity-range-arrow" aria-label={`The ${unit} before`} title={`The ${unit} before`}
            onClick={() => { onChange(stepRange(range, -1, shown?.from)); }}>‹</button>
          <span className="activity-range-days-shown">{shown ? `${formatDay(shown.from)} to ${formatDay(shown.to)}` : "…"}</span>
          <button type="button" className="activity-range-arrow" aria-label={`The ${unit} after`} title={`The ${unit} after`}
            onClick={() => { onChange(stepRange(range, 1, shown?.from)); }}>›</button>
          {away && (
            <button type="button" className="activity-range-now" onClick={() => { onChange({ period: range.period }); }}>
              This {unit}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

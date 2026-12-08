// Performance over time on the Reports page: billings, calls with candidates
// and with clients, client meetings, internal interviews, CVs sent, each stage category and
// placements by week, month, quarter or year, with the totals
// (year to date by default), conversions from one category to the next, and
// the average days from a job opening to its first CV and to its first
// placement. Owners and admins choose whose numbers. Each number (but the
// averages and conversions) opens the list behind it.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { formatDay } from "../labels";
import { PerformanceItems } from "./ActivityItems";
import { ErrorMessage } from "./ErrorMessage";
import { type People, PeoplePicker, peopleLabel } from "./PeoplePicker";
import { GRAINS, money, type Open, OpenButton, type Opener, PerformanceTable } from "./PerformanceTable";
import { targetCategories, useStageCategories } from "./stages/categories";

export { periodLabel } from "./PerformanceTable";

type Grain = Schemas["PerformanceGrain"];
type Range = "ytd" | "last_year" | "last_12" | "custom";

const RANGES: [Range, string][] = [["ytd", "This year to date"], ["last_year", "Last year"], ["last_12", "Last 12 months"], ["custom", "Custom"]];

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The year and month (1-12) it is at an instant in a time zone (the agency's; this computer's when none). */
export function yearMonthIn(now: Date, timeZone?: string): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "numeric" }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: part("year"), month: part("month") };
}

/**
 * The days a range stands for ("" leaves it to the server: this year so far),
 * by the agency's calendar: on 1 January in Kuala Lumpur, "last year" is the
 * year just ended there, whatever the computer's zone.
 */
export function rangeDates(r: Range, now: Date, timeZone?: string): { from: string; to: string } {
  const { year: y, month } = yearMonthIn(now, timeZone);
  if (r === "last_year") return { from: `${String(y - 1)}-01-01`, to: `${String(y - 1)}-12-31` };
  if (r === "last_12") return { from: iso(new Date(Date.UTC(y, month - 1 - 11, 1))), to: "" };
  return { from: "", to: "" };
}

const jobs = (n: number) => `${String(n)} ${n === 1 ? "job" : "jobs"}`;
const days = (d: Schemas["PerformanceDays"]) => (d.average === null ? "–" : `${String(d.average)} days`);

export function PerformanceReport({ canChoose, meId }: { canChoose: boolean; meId?: string }) {
  const [grain, setGrain] = useState<Grain>("month");
  const [range, setRange] = useState<Range>("ytd");
  const [dates, setDates] = useState({ from: "", to: "" });
  const [people, setPeople] = useState<People>("team");
  const [open, setOpen] = useState<Open | null>(null); // the number whose list is open
  const listId = useId();
  const panel = useRef<HTMLElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  // Escape closes the list, back to its number: pressed in the report (or nowhere in particular), not in a
  // menu or dock elsewhere, nor while typing a date or choosing people (they close first).
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target;
      if (t instanceof Node && t !== document && t !== document.body && !panel.current?.contains(t)) return;
      if (t instanceof Element && t.closest("input, textarea, select, dialog, [role=dialog], .people-picker")) return;
      setOpen(null);
      buttons.current.get(open.key)?.focus();
    };
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("keydown", esc); };
  }, [open]);
  // A list opens under the table, which can be a year of weeks long: bring it into view.
  const openKey = open?.key;
  useEffect(() => {
    const el = openKey ? document.getElementById(listId) : null;
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" });
  }, [openKey, listId]);
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const allCats = useStageCategories().data?.items ?? [];
  const cats = targetCategories(allCats);
  const team = useQuery({
    queryKey: ["reports", "activity", "week"],
    queryFn: async () => unwrap(await api.GET("/v1/reports/activity", { params: { query: { period: "week" } } })),
    enabled: canChoose,
  });
  const everyone = (team.data?.rows ?? []).map((r) => ({ id: r.userId, name: r.userName }));
  const users = canChoose && people !== "team" ? people : undefined;
  const perf = useQuery({
    queryKey: ["reports", "performance", grain, dates, users],
    queryFn: async () => unwrap(await api.GET("/v1/reports/performance", {
      params: { query: { grain, from: dates.from || undefined, to: dates.to || undefined, user: users } },
    })),
    placeholderData: keepPreviousData,
  });
  const p = perf.data;
  const opener: Opener = {
    listId, open, busy: perf.isPlaceholderData,
    toggle: (o) => { setOpen(open?.key === o.key ? null : o); },
    register: (key, el) => { if (el) buttons.current.set(key, el); else buttons.current.delete(key); },
  };
  const label = (key: string) => allCats.find((c) => c.key === key)?.label ?? key;
  const whose = canChoose ? peopleLabel(people, new Map(everyone.map((x) => [x.id, x.name])), meId) : "Me";
  const totalName = range === "ytd" ? "Year to date" : "Total";
  const card = (metric: string, title: string): Open => ({
    key: `cards|${p?.from ?? ""}|${p?.to ?? ""}|${metric}|${title}`, name: `${totalName}, ${title}`,
    from: p?.from ?? "", to: p?.to ?? "", metric, label: `${totalName}: ${title} list`, where: "cards",
  });
  const list = (where: Open["where"]) => open?.where === where && p && (
    <PerformanceItems id={listId} label={open.label} metric={open.metric} from={open.from} to={open.to} users={p.users} />
  );
  return (
    <section className="panel" aria-label="Performance" ref={panel}>
      <div className="row spread">
        <h3>Performance{whose === "Whole team" ? "" : `: ${whose}`}</h3>
        {canChoose && <PeoplePicker people={people} onChange={(x) => { setPeople(x); setOpen(null); }} everyone={everyone} meId={meId} />}
      </div>
      <div className="row report-controls">
        <div className="row" role="group" aria-label="By">
          {GRAINS.map(([g, text]) => (
            <button key={g} type="button" className="choice-pill" aria-pressed={grain === g} onClick={() => { setGrain(g); setOpen(null); }}>{text}</button>
          ))}
        </div>
        <div className="row" role="group" aria-label="Range">
          {RANGES.map(([r, text]) => (
            <button key={r} type="button" className="choice-pill" aria-pressed={range === r}
              onClick={() => { setRange(r); setOpen(null); if (r !== "custom") setDates(rangeDates(r, new Date(), me.data?.timeZone)); }}>{text}</button>
          ))}
          {range === "custom" && (
            <>
              <input type="date" aria-label="Performance from" value={dates.from} onChange={(e) => { setDates({ ...dates, from: e.target.value }); setOpen(null); }} />
              <input type="date" aria-label="Performance to" value={dates.to} onChange={(e) => { setDates({ ...dates, to: e.target.value }); setOpen(null); }} />
            </>
          )}
        </div>
      </div>
      <ErrorMessage error={perf.error} />
      {p && (
        <>
          <p className="muted small">{formatDay(p.from)} to {formatDay(p.to)}</p>
          <div className="kpis five">
            {!p.feesHidden && (
              <OpenButton o={card("placements", "Billings")} opener={opener} className="kpi" still="kpi" empty={p.total.fees.length === 0}>
                <span className="kpi-label">Billings ({totalName.toLowerCase()})</span><strong className="kpi-money">{money(p.total.fees)}</strong>
              </OpenButton>
            )}
            <OpenButton o={card("placements", "Placements")} opener={opener} className="kpi" still="kpi" empty={p.total.placements === 0}>
              <span className="kpi-label">Placements</span><strong>{p.total.placements}</strong>
            </OpenButton>
            <OpenButton o={card("cvsSent", "CVs sent")} opener={opener} className="kpi" still="kpi" empty={p.total.cvsSent === 0}>
              <span className="kpi-label">CVs sent</span><strong>{p.total.cvsSent}</strong>
            </OpenButton>
            <div className="kpi"><span className="kpi-label">Job open to first CV</span><strong>{days(p.daysToFirstCv)}</strong>
              <small className="muted">average, {jobs(p.daysToFirstCv.jobs)}</small></div>
            <div className="kpi"><span className="kpi-label">Job open to placement</span><strong>{days(p.daysToFill)}</strong>
              <small className="muted">average, {jobs(p.daysToFill.jobs)}</small></div>
          </div>
          {list("cards")}
          <PerformanceTable p={p} cats={cats} totalName={totalName} opener={opener} />
          {list("table")}
          {p.feesHidden && <p className="muted small">Billings are not shown to your role.</p>}
          <h4>Conversion</h4>
          <p className="muted small">
            Of the applications (a candidate on a job) moved into a stage in this range, how many have reached the next one (or gone further) so far.
            A candidate on two jobs counts twice.
          </p>
          <div className="conversions">
            {p.conversions.map((c) => (
              <div className="conversion" key={`${c.from}>${c.to}`}>
                <span>{label(c.from)} → {label(c.to)}</span>
                <strong>{c.percent === null ? "–" : `${String(c.percent)}%`}</strong>
                <small className="muted">{c.reached} of {c.entered}</small>
              </div>
            ))}
          </div>
          <p className="muted small">
            Candidate calls: screening and update calls, reference checks and call notes on a candidate. Client calls: business development and
            update calls and call notes with a contact or about a company or job. CVs sent: candidates moved to Submitted and CVs emailed, once per candidate a day. A stage counts the candidates moved into it, once per
            candidate in a period. Placements and billings go by the start date. The times are over the jobs owned by those shown; a job&apos;s first CV
            is its first candidate moved to Submitted or CV emailed from it, whichever came first. Click a number to see what is behind it.
          </p>
        </>
      )}
    </section>
  );
}

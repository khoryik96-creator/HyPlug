// The dashboard's one Today list (1.191.0): what needs you, best first, in
// place of Needs you today, Your tasks, Offers to approve, Lead follow-ups
// and My upcoming interviews. Filters by kind, a row's buttons beside it,
// and how much of today is done. Chasers are drafts: nothing is sent until
// the person sends it from the email composer.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Permission, unwrap } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import { useRowsHigh } from "./fiveRows";
import { type Composing, TodayCompose } from "./TodayCompose";
import { FILTERS, type Filter, type TodayItem, updated } from "./todayModel";
import { plainTitle, TodayRow } from "./TodayRow";
import { type Choice, useTodayChoices, useTodayList } from "./useToday";
import "./today.css";

const GONE_WORDS: Record<Choice["gone"], string> = { done: "Done", later: "Put off", stop: "Stopped", closed: "Not a fit" };

export function TodayList({ permissions }: { permissions: Permission[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const list = useTodayList(filter);
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 60_000 });
  const { choose, undo } = useTodayChoices(me.data?.timeZone);
  const [last, setLast] = useState<Choice | null>(null);
  const [composing, setComposing] = useState<Composing | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const rows = useRef<HTMLUListElement>(null);
  useRowsHigh(rows, list.data?.items); // five rows shown, the rest scroll
  useEffect(() => { // "updated 5 minutes ago" keeps true
    const t = setInterval(() => { setNow(Date.now()); }, 60_000);
    return () => { clearInterval(t); };
  }, []);
  const may = { email: permissions.includes("emails:send"), whatsapp: permissions.includes("emails:send") && permissions.includes("notes:create") };
  const pick = (c: Choice) => { setLast(c); choose.mutate(c); };
  // Sent from the composer: a chaser is put off (the client gets time to answer), telling the candidate is done.
  const sent = (it: TodayItem) => { pick(it.kind === "client_answer" ? { it, gone: "done" } : { it, gone: "later", later: "tomorrow" }); };

  const l = list.data;
  if (!l) return list.error ? <section className="panel" aria-label="Today"><ErrorMessage error={list.error} /></section> : null;
  const share = l.totalToday > 0 ? Math.round((l.doneToday / l.totalToday) * 100) : 0;
  const canUndo = last && last.it.kind !== "lead_follow_up" && last.gone !== "closed";
  return (
    <div className="td-wrap">
      <section className="panel td-list" aria-label="Today">
        <div className="td-head">
          <h2>Today {l.counts.all > 0 && <span className="td-count">{l.counts.all}</span>}</h2>
          <span className="muted small">Best first · {updated(list.dataUpdatedAt, now)}</span>
        </div>
        <div className="td-filters" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" className={filter === f.id ? "on" : ""} aria-pressed={filter === f.id}
              onClick={() => { setFilter(f.id); }}>{f.label} {l.counts[f.id]}</button>
          ))}
        </div>
        {last && (
          <p className="td-last small" role="status">
            {GONE_WORDS[last.gone]}: {plainTitle(last.it)}.{" "}
            {canUndo && <button type="button" className="link" disabled={undo.isPending} onClick={() => { undo.mutate(last.it); setLast(null); }}>Undo</button>}
          </p>
        )}
        <ErrorMessage error={choose.error ?? undo.error} />
        {l.items.length === 0 && (
          <p className="td-empty muted">{l.counts.all === 0 ? "Nothing needs you right now." : "Nothing here right now."}</p>
        )}
        <ul className="td-rows" ref={rows}>
          {l.items.map((it) => (
            <TodayRow key={it.key} it={it} now={now} zone={me.data?.timeZone} may={may} busy={choose.isPending} onChoose={pick} onCompose={setComposing} />
          ))}
        </ul>
        {l.total > l.items.length && <p className="muted small">The first {l.items.length} of {l.total} are shown: the rest come up as these are done.</p>}
      </section>
      <aside className="td-side" aria-label="Done today">
        <section className="panel">
          <h3>Done today</h3>
          <div className="td-done">{l.doneToday} <span className="muted small">of {l.totalToday}</span></div>
          <div className="td-bar" role="progressbar" aria-label="Done today" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
            <i style={{ width: `${String(share)}%` }} />
          </div>
          <div className="td-later">{l.putOff === 0 ? "Nothing put off" : `${String(l.putOff)} put off until tomorrow`}</div>
        </section>
      </aside>
      {composing && (
        <TodayCompose composing={composing} onSent={() => { sent(composing.it); }} onClose={() => { setComposing(null); }} />
      )}
    </div>
  );
}

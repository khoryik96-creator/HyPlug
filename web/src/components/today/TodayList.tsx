// The dashboard's one Today list (1.191.0): what needs you, best first, in
// place of Needs you today, Your tasks, Offers to approve, Lead follow-ups
// and My upcoming interviews. Filters by kind, a row's buttons beside it
// (Done on every one, 1.259.0), what was done today, and the Archive of the
// last 30 days. Chasers are drafts: nothing is sent until
// the person sends it from the email composer.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Permission, unwrap } from "../../api/client";
import { ArchiveIcon } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import { useRowsHigh } from "./fiveRows";
import { useNextDone } from "./nextDone";
import { type Composing, TodayCompose } from "./TodayCompose";
import { TodayLast } from "./TodayLast";
import { ARCHIVE, FILTERS, type Filter, type TodayItem, updated } from "./todayModel";
import { TodayRow } from "./TodayRow";
import { TodaySide } from "./TodaySide";
import { type Choice, useTodayChoices, useTodayList } from "./useToday";
import "./today.css";

export function TodayList({ permissions }: { permissions: Permission[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const list = useTodayList(filter);
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 60_000 });
  const { choose, undo } = useTodayChoices(me.data?.timeZone);
  const [last, setLast] = useState<Choice | null>(null);
  const [composing, setComposing] = useState<Composing | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const rows = useRef<HTMLUListElement>(null);
  const archive = useRef<HTMLAnchorElement>(null);
  useRowsHigh(rows, list.data?.items); // five rows shown, the rest scroll
  const goOnFrom = useNextDone(rows, !choose.isPending, list.data?.items, archive);
  useEffect(() => { // "updated 5 minutes ago" keeps true
    const t = setInterval(() => { setNow(Date.now()); }, 60_000);
    return () => { clearInterval(t); };
  }, []);
  const may = { email: permissions.includes("emails:send"), whatsapp: permissions.includes("emails:send") && permissions.includes("notes:create") };
  const pick = (c: Choice) => {
    if (c.byKey) goOnFrom(list.data?.items.findIndex((x) => x.key === c.it.key) ?? 0);
    setLast(c);
    choose.mutate(c, { onError: () => { setLast(null); } }); // it is back on the list, with why it was not done
  };
  // Sent from the composer: a chaser is put off (the client gets time to answer), telling the candidate is done.
  const sent = (it: TodayItem) => { pick(it.kind === "client_answer" ? { it, gone: "done" } : { it, gone: "later", later: "tomorrow" }); };

  const l = list.data;
  if (!l) return list.error ? <section className="panel" aria-label="Today"><ErrorMessage error={list.error} /></section> : null;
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
          <a className="td-archive" href={ARCHIVE} ref={archive}><ArchiveIcon />Archive</a>
        </div>
        {last && <TodayLast last={last} className="td-last small" busy={undo.isPending || choose.isPending} onUndo={() => { undo.mutate(last.it); setLast(null); }} />}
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
      <TodaySide list={l} zone={me.data?.timeZone} busy={undo.isPending || choose.isPending}
        onPutBack={(it) => { undo.mutate(it); if (last?.it.key === it.key) setLast(null); }} />
      {composing && (
        <TodayCompose composing={composing} onSent={() => { sent(composing.it); }} onClose={() => { setComposing(null); }} />
      )}
    </div>
  );
}

// The Today list's Archive (1.259.0): what this person finished in the last
// 30 days, by day, newest first. Only their own, whatever their role. Put
// back returns a row to the list where that is possible. After 30 days an
// item leaves the Archive only: a task keeps its own record.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, unwrap } from "../api/client";
import { ErrorMessage } from "../components/ErrorMessage";
import { FinishedRow } from "../components/today/FinishedRow";
import { dayTitle, plainTitle, type TodayFinished } from "../components/today/todayModel";
import { useTodayArchive, useTodayChoices } from "../components/today/useToday";
import { usePageTitle } from "../pageTitle";
import "../components/today/today.css";

export function TodayArchive() {
  usePageTitle("Today archive");
  const pages = useTodayArchive();
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 60_000 });
  const { undo } = useTodayChoices(me.data?.timeZone);
  const [back, setBack] = useState<TodayFinished | null>(null);
  const putBack = (it: TodayFinished) => { undo.mutate(it, { onSuccess: () => { setBack(it); } }); };

  const first = pages.data?.pages[0]; // the counts, days and today of the latest read
  const items = pages.data?.pages.flatMap((p) => p.items) ?? [];
  const days = (first?.days ?? []).map((d) => ({ ...d, items: items.filter((it) => it.day === d.day) })).filter((d) => d.items.length > 0);
  return (
    <main className="td-arch">
      <nav className="crumbs" aria-label="Breadcrumb"><a href="#/">← Today</a></nav>
      <h2>Archive {first && first.total > 0 && <span className="td-count">{first.total}</span>}</h2>
      <p className="muted">What you finished from your Today list. Done items are kept for {first?.keptDays ?? 30} days.</p>
      {back && <p className="small" role="status">Back on your Today list: {plainTitle(back)}.</p>}
      <ErrorMessage error={pages.error ?? undo.error} />
      {!first && !pages.error && <p className="muted">Loading…</p>}
      {first?.total === 0 && (
        <section className="panel td-none">
          <p><b>Nothing here yet.</b></p>
          <p className="muted">Press Done on a row of your <a href="#/">Today list</a> and it is listed here, by day.</p>
        </section>
      )}
      {days.map((d) => (
        <section key={d.day} className="panel td-day" aria-label={dayTitle(d.day, first?.today ?? d.day)}>
          <h3>{dayTitle(d.day, first?.today ?? d.day)} <span className="muted small">{d.count} done</span></h3>
          <ul className="td-finished">
            {d.items.map((it) => <FinishedRow key={`${it.key} ${it.doneAt}`} it={it} zone={me.data?.timeZone} busy={undo.isPending} onPutBack={putBack} />)}
          </ul>
        </section>
      ))}
      {pages.hasNextPage && (
        <button type="button" className="secondary" disabled={pages.isFetchingNextPage} onClick={() => { void pages.fetchNextPage(); }}>
          {pages.isFetchingNextPage ? "Loading…" : `Show more (${String((first?.total ?? 0) - items.length)} left)`}
        </button>
      )}
    </main>
  );
}

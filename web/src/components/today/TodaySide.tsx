// Beside the Today list: how much of today is done, and what was (1.259.0),
// newest first: four shown, the rest scroll. Put back returns a row to the list.
import { useRef } from "react";

import { useRowsHigh } from "./fiveRows";
import { FinishedRow } from "./FinishedRow";
import { ARCHIVE, type TodayFinished, type TodayList } from "./todayModel";

const SHOWN_DONE = 4;

export function TodaySide({ list: l, zone, busy, onPutBack }: { list: TodayList; zone?: string; busy: boolean; onPutBack: (it: TodayFinished) => void }) {
  const rows = useRef<HTMLUListElement>(null);
  useRowsHigh(rows, l.done, SHOWN_DONE);
  const share = l.totalToday > 0 ? Math.round((l.doneToday / l.totalToday) * 100) : 0;
  return (
    <aside className="td-side" aria-label="Done today">
      <section className="panel">
        <h3>Done today</h3>
        <div className="td-done">{l.doneToday} <span className="muted small">of {l.totalToday}</span></div>
        <div className="td-bar" role="progressbar" aria-label="Done today" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
          <i style={{ width: `${String(share)}%` }} />
        </div>
        <ul className="td-finished" ref={rows} hidden={l.done.length === 0}>
          {l.done.map((it) => <FinishedRow key={`${it.key} ${it.doneAt}`} it={it} zone={zone} busy={busy} onPutBack={onPutBack} />)}
        </ul>
        {l.doneToday > l.done.length && l.done.length > 0 && <p className="small"><a href={ARCHIVE}>All {l.doneToday} in the Archive</a></p>}
        <div className="td-later">{l.putOff === 0 ? "Nothing put off" : `${String(l.putOff)} put off until tomorrow`}</div>
      </section>
    </aside>
  );
}

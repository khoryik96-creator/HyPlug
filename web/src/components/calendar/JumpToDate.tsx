// Today in the calendar's toolbar (1.112.0): a click opens a small month
// under it to go to any date (‹ › for the month before or after, today
// marked, the date shown chosen) and Go to today. A date picked is shown in
// the view chosen (month, week, day or agenda). The arrow keys move the day,
// Enter picks it; Escape or a click elsewhere closes it.
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { addDays, daysFor, fullDateLabel, sameDay, startDay } from "./dates";

const monthOf = (day: Date) => new Date(day.getFullYear(), day.getMonth(), 1);
const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export function JumpToDate({ shown, onPick }: { shown: Date; onPick: (day: Date) => void }) {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(() => startDay(shown)); // the day the keyboard is on
  const month = monthOf(focused);
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false); // the keyboard moved: the focus follows the day

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => { document.removeEventListener("pointerdown", away); };
  }, [open]);
  useEffect(() => {
    if (!open || !moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLButtonElement>("[tabindex='0']")?.focus();
  }, [open, focused]);

  const close = () => { setOpen(false); toggle.current?.focus(); };
  const pick = (day: Date) => { close(); onPick(startDay(day)); };
  const go = (day: Date) => { moved.current = true; setFocused(startDay(day)); };
  const keys = (event: KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
    const step = STEP[event.key];
    if (step !== undefined && event.target instanceof HTMLElement && grid.current?.contains(event.target)) {
      event.preventDefault();
      go(addDays(focused, step));
    }
  };
  const today = new Date();
  const days = daysFor(month, "month");
  return (
    <div className="calendar-jump" ref={box} onKeyDown={keys}>
      <button ref={toggle} type="button" aria-haspopup="dialog" aria-expanded={open} title="Go to a date"
        onClick={() => { if (open) { setOpen(false); return; } go(shown); setOpen(true); }}>
        Today<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && <div className="calendar-jump-pop" role="dialog" aria-label="Go to a date">
        <div className="calendar-jump-head">
          <button type="button" aria-label="Previous month" onClick={() => { setFocused(new Date(month.getFullYear(), month.getMonth() - 1, 1)); }}>‹</button>
          <strong aria-live="polite">{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</strong>
          <button type="button" aria-label="Next month" onClick={() => { setFocused(new Date(month.getFullYear(), month.getMonth() + 1, 1)); }}>›</button>
        </div>
        <div className="calendar-jump-days" ref={grid}>
          {days.slice(0, 7).map((day) => <span key={`h${day.toISOString()}`} className="calendar-jump-weekday" aria-hidden="true">
            {day.toLocaleDateString(undefined, { weekday: "short" }).slice(0, 2)}</span>)}
          {days.map((day) => {
            const classes = [day.getMonth() !== month.getMonth() && "outside", sameDay(day, today) && "today", sameDay(day, shown) && "chosen"].filter(Boolean).join(" ");
            return <button key={day.toISOString()} type="button" className={classes || undefined} aria-label={fullDateLabel(day)}
              aria-current={sameDay(day, today) ? "date" : undefined} aria-pressed={sameDay(day, shown)}
              tabIndex={sameDay(day, focused) ? 0 : -1} onClick={() => { pick(day); }}>{day.getDate()}</button>;
          })}
        </div>
        <button type="button" className="calendar-jump-today" onClick={() => { pick(today); }}>Go to today</button>
      </div>}
    </div>
  );
}

// /date in a note (1.131.0): typing /date opens a small calendar under the
// note; the day chosen is written in its place ("📅 12 Dec 2026") and, when
// the note is added, reminds you that day in your bell. Escape or Cancel
// leaves "/date" as typed.
import { type KeyboardEvent, type SyntheticEvent, useRef, useState } from "react";

import { dateMark, dateShortcutAt, localDay, MAX_REMINDERS, putDate, remindersIn } from "./dateShortcut";

const QUICK = [{ label: "Today", days: 0 }, { label: "Tomorrow", days: 1 }, { label: "In a week", days: 7 }];

export function useDateShortcut({ value, onValue }: { value: string; onValue: (v: string) => void }) {
  const box = useRef<HTMLTextAreaElement | null>(null);
  const [at, setAt] = useState<number | null>(null); // where /date was typed, while the calendar is open
  const [day, setDay] = useState(localDay(1));
  const close = () => { setAt(null); };
  const pick = (chosen: string) => {
    if (at === null || value.slice(at, at + 5).toLowerCase() !== "/date" || chosen < localDay()) return;
    const next = putDate(value, at, chosen);
    onValue(next.value);
    setAt(null);
    const el = box.current;
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(next.caret, next.caret); });
  };
  const onInput = (e: SyntheticEvent<HTMLTextAreaElement>) => {
    box.current = e.currentTarget;
    const text = e.currentTarget.value;
    const start = dateShortcutAt(text, e.currentTarget.selectionStart);
    if (start !== null) { setAt(start); setDay(localDay(1)); }
    else if (at !== null && text.slice(at, at + 5).toLowerCase() !== "/date") setAt(null); // the /date it was for, edited away
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    box.current = e.currentTarget;
    if (at !== null && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  };
  const reminders = remindersIn(value).filter((d) => d >= localDay()); // a day already past is only words
  return {
    /** For the note's text box. */
    boxProps: { onInput, onKeyDown, onFocus: (e: SyntheticEvent<HTMLTextAreaElement>) => { box.current = e.currentTarget; } },
    /** The calendar, under the note, while /date is being chosen. */
    panel: at !== null && (
      <div className="date-shortcut" role="group" aria-label="Remind me on">
        <span className="small muted">Remind me on</span>
        {QUICK.map((q) => (
          <button key={q.label} type="button" className="doc-btn" onClick={() => { pick(localDay(q.days)); }}>{q.label}</button>
        ))}
        <input type="date" aria-label="Day to be reminded" value={day} min={localDay()} max={localDay(5 * 365 - 2)}
          onChange={(e) => { setDay(e.target.value); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); pick(day); }
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); box.current?.focus(); }
          }} />
        <button type="button" disabled={!day || day < localDay()} onClick={() => { pick(day); }}>Set reminder</button>
        <button type="button" className="link" onClick={() => { close(); box.current?.focus(); }}>Cancel</button>
      </div>
    ),
    /** The days the note reminds of, as it is (YYYY-MM-DD). */
    reminders,
    /** What to say about them under the note. */
    said: reminders.length === 0 ? null : (
      <p className={`small ${reminders.length > MAX_REMINDERS ? "warning" : "muted"} mention-who`} role={reminders.length > MAX_REMINDERS ? "alert" : undefined}>
        🔔 Reminds you on {reminders.map((d) => dateMark(d).slice(3)).join(", ")}, in your bell that day
        {reminders.length > MAX_REMINDERS ? ` (at most ${String(MAX_REMINDERS)}: take some out)` : ""}.
      </p>
    ),
  };
}

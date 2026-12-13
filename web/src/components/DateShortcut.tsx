// /date in a note (1.131.0): typing /date opens a small calendar under the
// note; the day chosen is written in its place ("📅 12 Dec 2026") and, when
// the note is added (or, from 1.184.1, an edit of it saved), reminds you
// that day in your bell. Escape or Cancel leaves "/date" as typed. Days are
// the agency's (as the bell counts them), and only roles that see tasks are
// offered it: a reminder is a task.
import { type FocusEvent, type KeyboardEvent, type SyntheticEvent, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { api, unwrap } from "../api/client";
import { dateMark, dateShortcutAt, dateShortcutStill, localDay, MAX_REMINDERS, putDate, remindersIn } from "./noteDates";

const QUICK = [{ label: "Today", days: 0 }, { label: "Tomorrow", days: 1 }, { label: "In a week", days: 7 }];

export function useDateShortcut({ value, onValue }: { value: string; onValue: (v: string) => void }) {
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 5 * 60_000 });
  const permissions: unknown = me.data?.permissions; // read defensively: an answer of another shape grants nothing
  const offered = Array.isArray(permissions) && permissions.includes("automations.tasks:read");
  const zone = typeof me.data?.timeZone === "string" ? me.data.timeZone : undefined;
  const day = (days = 0) => localDay(days, new Date(), zone);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const [at, setAt] = useState<number | null>(null); // where /date was typed
  const [chosen, setChosen] = useState(day(1));
  // Open while the note still has that /date: not once it is added, edited away or typed on into another word.
  const open = offered && at !== null && dateShortcutStill(value, at);
  const close = () => { setAt(null); };
  const pick = (picked: string) => {
    if (!open || picked < day()) return;
    const next = putDate(value, at, picked);
    onValue(next.value);
    setAt(null);
    const el = box.current;
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(next.caret, next.caret); });
  };
  const onInput = (e: SyntheticEvent<HTMLTextAreaElement>) => {
    box.current = e.currentTarget;
    const start = dateShortcutAt(e.currentTarget.value, e.currentTarget.selectionStart);
    if (start !== null) { setAt(start); setChosen(day(1)); }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    box.current = e.currentTarget;
    if (open && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  };
  const reminders = offered ? remindersIn(value).filter((d) => d >= day()) : []; // a day already past is only words
  return {
    /** Whether /date is offered (the role sees tasks). */
    offered,
    /** For the note's text box. */
    boxProps: { onInput, onKeyDown, onFocus: (e: SyntheticEvent<HTMLTextAreaElement>) => { box.current = e.currentTarget; } },
    /** The calendar, under the note, while /date is being chosen. */
    panel: open && (
      <div className="date-shortcut" role="group" aria-label="Remind me on">
        <span className="small muted">Remind me on</span>
        {QUICK.map((q) => (
          <button key={q.label} type="button" className="doc-btn" onClick={() => { pick(day(q.days)); }}>{q.label}</button>
        ))}
        <input type="date" aria-label="Day to be reminded" value={chosen} min={day()} max={day(5 * 365 - 2)}
          onChange={(e) => { setChosen(e.target.value); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); pick(chosen); }
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); box.current?.focus(); }
          }} />
        <button type="button" disabled={!chosen || chosen < day()} onClick={() => { pick(chosen); }}>Set reminder</button>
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

type BoxHandlers = {
  onInput: (e: SyntheticEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onFocus: (e: FocusEvent<HTMLTextAreaElement>) => void;
};

/** The note box's props when both the @ list and /date listen to it: Escape closes the calendar first. */
export function listenBoth<P extends BoxHandlers>(tags: P, dates: BoxHandlers): P {
  return {
    ...tags,
    onInput: (e: SyntheticEvent<HTMLTextAreaElement>) => { tags.onInput(e); dates.onInput(e); },
    onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => { dates.onKeyDown(e); if (!e.defaultPrevented) tags.onKeyDown(e); },
    onFocus: (e: FocusEvent<HTMLTextAreaElement>) => { tags.onFocus(e); dates.onFocus(e); },
  };
}

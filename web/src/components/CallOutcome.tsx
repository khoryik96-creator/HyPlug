// How a call ended, in one tap (1.195.0): Interested, Not now, Not interested,
// Call back, No answer or Voicemail, on a call with a candidate or a client's
// contact (a screening call, a call, an update call, a business development
// call; never a reference check, a meeting or an internal interview).
// Optional: tapped again, it is taken off; the arrow keys move between them.
// Call back offers the day to be reminded right there (a task, as /date's).
// Once the server has learned from enough calls, the outcome the note points
// to is suggested ("Suggested: Call back"): tapped, it is chosen; never saved
// by itself.
import { type KeyboardEvent, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../api/client";
import { CALL_OUTCOME, keysOf } from "../labels";
import { dateMark, localDay } from "./noteDates";
import { useOutcomeSuggestion } from "./useOutcomeSuggestion";
import "./call-outcome.css";

type Outcome = Schemas["CallOutcome"];
type Kind = Schemas["NoteKind"];

/** The kinds of note that are calls with an outcome. */
export const OUTCOME_KINDS = new Set<Kind>(["screening", "call", "update_call", "bd_call"]);

const QUICK = [{ label: "Today", days: 0 }, { label: "Tomorrow", days: 1 }, { label: "In a week", days: 7 }];

/** Left and right (or up and down) move between the choices, as in a toolbar. */
function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
  const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (step === 0) return;
  const choices = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button.outcome-choice")];
  const at = choices.findIndex((b) => b === document.activeElement);
  if (at < 0) return;
  e.preventDefault();
  choices[(at + step + choices.length) % choices.length]?.focus();
}

export function OutcomePicker({ value, onChange, suggested = null }: {
  value: Outcome | null; onChange: (o: Outcome | null) => void; suggested?: Outcome | null;
}) {
  const title = useId();
  return (
    <div className="outcome-picker full">
      <span className="small muted outcome-title" id={title}>How did it end? (optional)</span>
      <div role="group" aria-labelledby={title} className="outcome-choices" onKeyDown={moveFocus}>
        {keysOf(CALL_OUTCOME).map((o) => (
          <button key={o} type="button" className={`outcome-choice o-${o}`} aria-pressed={value === o}
            onClick={() => { onChange(value === o ? null : o); }}>{CALL_OUTCOME[o]}</button>
        ))}
      </div>
      {suggested && value === null && (
        <p className="small outcome-suggested">
          <button type="button" className="outcome-suggestion" onClick={() => { onChange(suggested); }}>
            Suggested: {CALL_OUTCOME[suggested]}
          </button>
          <span className="muted"> learned from past calls: tap to choose it</span>
        </p>
      )}
    </div>
  );
}

/** Call back's day: the reminder it becomes, in your bell that day. */
function CallBackDay({ day, onDay, zone }: { day: string | null; onDay: (d: string | null) => void; zone?: string }) {
  const today = localDay(0, new Date(), zone);
  return (
    <div className="full">
      <div className="date-shortcut call-back-day" role="group" aria-label="Remind me on">
        <span className="small muted">Remind me on</span>
        {QUICK.map((q) => {
          const d = localDay(q.days, new Date(), zone);
          return <button key={q.label} type="button" className="doc-btn" aria-pressed={day === d} onClick={() => { onDay(day === d ? null : d); }}>{q.label}</button>;
        })}
        <input type="date" aria-label="Day to call back" value={day ?? ""} min={today} max={localDay(5 * 365 - 2, new Date(), zone)}
          onChange={(e) => { onDay(e.target.value && e.target.value >= today ? e.target.value : null); }} />
      </div>
      <p className="small muted mention-who" role="status">
        {day ? `🔔 Reminds you on ${dateMark(day).slice(3)}, in your bell that day.` : "No reminder: pick a day to be reminded to call back."}
      </p>
    </div>
  );
}

/**
 * A call's outcome, as chosen on its form: the picker (none for a kind
 * without one), the outcome, and Call back's reminder day when one is
 * picked (for a role that sees tasks). text is the note so far, read for a
 * suggestion while no outcome is chosen; initial and initialDay are what
 * the form starts with (a note edited, or a draft brought back after a reload).
 */
export function useCallOutcome({ kind, text, initial = null, initialDay = null }: {
  kind: Kind; text: string; initial?: Outcome | null; initialDay?: string | null;
}) {
  const takes = OUTCOME_KINDS.has(kind);
  const [outcome, setOutcome] = useState<Outcome | null>(initial);
  const [day, setDay] = useState<string | null>(initialDay);
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 5 * 60_000 });
  const permissions: unknown = me.data?.permissions; // read defensively: an answer of another shape grants nothing
  const remind = Array.isArray(permissions) && permissions.includes("automations.tasks:read");
  const zone = typeof me.data?.timeZone === "string" ? me.data.timeZone : undefined;
  const suggested = useOutcomeSuggestion(takes && outcome === null ? kind : null, text);
  const chosen = takes ? outcome : null;
  // A day gone by since it was picked (past midnight, or a draft brought back) is no longer one: none is set in the past.
  const upcoming = day !== null && day >= localDay(0, new Date(), zone) ? day : null;
  return {
    outcome: chosen,
    /** Call back's day, to send as the note's reminder. */
    reminders: chosen === "call_back" && remind && upcoming ? [upcoming] : [],
    /** Call back's day as picked (kept in a call page's draft), whether or not this role is reminded. */
    remindOn: chosen === "call_back" ? upcoming : null,
    /** What the note says when nothing else was written: the outcome's name. */
    label: chosen ? CALL_OUTCOME[chosen] : "",
    picker: takes ? (
      <>
        <OutcomePicker value={outcome} onChange={setOutcome} suggested={suggested} />
        {outcome === "call_back" && remind && <CallBackDay day={upcoming} onDay={setDay} zone={zone} />}
      </>
    ) : null,
    /** Back to none (a new call, once one is saved). */
    reset: () => { setOutcome(null); setDay(null); },
  };
}

/** A call's outcome as a small tag (the timeline, the note read in full). */
export function OutcomeTag({ outcome }: { outcome?: Outcome | null }) {
  return outcome ? <span className={`outcome-tag o-${outcome}`}>{CALL_OUTCOME[outcome]}</span> : null;
}

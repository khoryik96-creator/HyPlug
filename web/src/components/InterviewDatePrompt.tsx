// Moving a candidate to an interview stage (every way: the next-step button,
// "Move to", dragging on the board, several at once, the candidate's jobs)
// offers to note when the interview is (1.147.0). The candidate has moved
// already; the date is optional. Given, it is an interview with the recruiter
// on it, as one scheduled from the candidate's job: it goes on their calendar
// (HyPlug's, and Outlook when connected), they are reminded by email the day
// before and on the dashboard, and the activity report counts it arranged.
// It only blocks the recruiter's time: no one else is invited (Outlook gets a
// hold with no attendees); inviting the candidate stays a separate step.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { api, ApiError, type Application, type Permission, type Schemas, unwrap } from "../api/client";
import { applicationInterviewsKey, interviewsKey } from "../api/keys";
import { formatWhen, STAGE } from "../labels";
import { lasting, StartTime } from "./calendar/Composer";
import { FormInvalid, fieldErrors } from "./forms";
import { SaveError } from "./SaveError";
import type { Column } from "./stages/columns";
import type { MoveRequest } from "./useMoveApplication";

type Mode = Schemas["InterviewMode"];
type Clash = { title: string; startsAt: string; interviewers: string[] };

const MODES: { value: Mode; label: string }[] = [{ value: "video", label: "Video" }, { value: "in_person", label: "In person" }, { value: "phone", label: "Phone" }];
const LENGTHS = [30, 45, 60, 90, 120, 180];

/** A move to an interview stage the user may note the interview of: from an earlier stage (a closed
 *  one reopened too), or to another interview stage (1st to 2nd Interview); never back from Offer. */
export function asksDate(m: MoveRequest, permissions: Permission[]): boolean {
  if (m.stage !== "interview" || !permissions.includes("interviews:schedule")) return false;
  if (m.app.stage === "offer" || m.app.stage === "placed") return false;
  return m.app.stage !== "interview" || (m.step ?? null) !== (m.app.step ?? null);
}

/** The interview's title: the stage, who and for which job (as the reminder and the calendar show it). */
export const interviewTitle = (app: Application, label: string) =>
  Array.from(`${label}: ${app.candidateName}, ${app.jobTitle} at ${app.companyName}`).slice(0, 100).join(""); // whole characters

/**
 * The candidates moved to an interview stage, asked one at a time: ask (after
 * the moves went through) queues those the user may note the interview of;
 * prompt is the one asked now, about the application current. Moved again
 * (on, back, rejected), the earlier question goes. columns name the stage
 * ("2nd Interview"); without them, stageOf names the stage the application
 * is shown at once moved (the job's own "1st Interview"), or is null when it
 * is shown at no interview stage (moved on, or off the page): not asked.
 */
export function useInterviewDates(permissions: Permission[], columns?: Column[], stageOf?: (applicationId: string) => string | null | undefined): {
  ask: (moved: MoveRequest[]) => void; after: (moving: Promise<unknown>, m: MoveRequest) => void; prompt: ReactNode; current?: string;
} {
  const [queue, setQueue] = useState<{ app: Application; label: string }[]>([]);
  const labelOf = (m: MoveRequest) => columns?.find((c) => c.stage === m.stage && c.step === m.step)?.label ?? STAGE.interview;
  const ask = (moved: MoveRequest[]) => {
    const asked = moved.filter((m) => asksDate(m, permissions)).map((m) => ({ app: m.app, label: labelOf(m) }));
    setQueue((q) => (q.some((d) => moved.some((m) => m.app.id === d.app.id)) || asked.length > 0
      ? [...q.filter((d) => !moved.some((m) => m.app.id === d.app.id)), ...asked] : q));
  };
  // Asks once the move went through: mutateAsync, as mutate's own onSuccess fires for the latest call only.
  const after = (moving: Promise<unknown>, m: MoveRequest) => { moving.then(() => { ask([m]); }, () => undefined); };
  const live = queue.filter((d) => stageOf?.(d.app.id) !== null);
  const now = live[0];
  const prompt = now ? (
    <InterviewDatePrompt key={`${now.app.id}-${now.label}`} app={now.app} label={stageOf?.(now.app.id) ?? now.label} permissions={permissions} more={live.length - 1}
      onClose={() => { setQueue((q) => q.filter((d) => d.app.id !== now.app.id)); }} onSkipRest={() => { setQueue([]); }} />
  ) : null;
  return { ask, after, prompt, current: now?.app.id };
}

export function InterviewDatePrompt({ app, label, permissions, more = 0, onClose, onSkipRest }: {
  app: Application;
  /** The interview stage they went to ("2nd Interview"). */
  label: string;
  permissions: Permission[];
  /** How many more candidates moved with them wait to be asked. */
  more?: number;
  onClose: () => void;
  onSkipRest?: () => void;
}) {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 60_000 });
  const [form, setForm] = useState({ day: "", time: "10:00", minutes: 60, mode: "video" as Mode });
  const [booked, setBooked] = useState<Schemas["Interview"] | null>(null);
  const calendar = permissions.includes("calendars:use");
  const save = useMutation({
    mutationFn: async (ignoreClashes: boolean) => {
      const start = new Date(`${form.day}T${form.time}`);
      if (!form.day || Number.isNaN(start.getTime())) throw new FormInvalid({ startsAt: "Choose the date." });
      const mine = me.data?.user.id;
      if (!mine) throw new Error("Still loading who you are: try again in a moment.");
      return unwrap(await api.POST("/v1/applications/{applicationId}/interviews", {
        params: { path: { applicationId: app.id } },
        body: { title: interviewTitle(app, label), startsAt: start.toISOString(), durationMinutes: form.minutes, mode: form.mode, interviewerIds: [mine], ignoreClashes },
      }));
    },
    onSuccess: async (saved) => {
      setBooked(saved);
      await queryClient.invalidateQueries({ queryKey: interviewsKey });
      await queryClient.invalidateQueries({ queryKey: applicationInterviewsKey(app.id) });
      await queryClient.invalidateQueries({ queryKey: ["calendar"] });
    },
  });
  const set = (change: Partial<typeof form>) => { setForm((f) => ({ ...f, ...change })); save.reset(); };
  const clash = save.error instanceof ApiError && save.error.code === "INTERVIEW_CLASH" ? save.error.details : null;
  const clashes = (clash?.clashes as Clash[] | undefined) ?? [];
  const appointments = ((clash?.calendarBusy as string[] | undefined) ?? []).length;
  const busy = [appointments === 1 ? "an appointment in your calendar" : appointments > 1 ? `${String(appointments)} appointments in your calendar` : "",
    ((clash?.calendarStale as string[] | undefined) ?? []).length > 0 ? "your Outlook has not synced lately, so you may be busy" : ""].filter(Boolean);
  const errors = fieldErrors(save.error);
  const next = more > 0 ? `Next (${String(more)} more)` : "Done";

  if (booked) {
    return (
      <section className="stage-prompt" aria-label={`Interview date for ${app.candidateName}`}>
        <h4>{app.candidateName}&apos;s {label.toLowerCase()} is noted: {formatWhen(booked.startsAt)}</h4>
        <p className="muted small" role="status">
          {calendar ? "It is on your calendar" : "It is on the candidate's job"}, and you get a reminder by email the day before.
        </p>
        <div className="row"><button type="button" className="primary" onClick={onClose}>{next}</button></div>
      </section>
    );
  }
  return (
    <section className="stage-prompt" aria-label={`Interview date for ${app.candidateName}`}>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(false); }}>
        <h4>{app.candidateName} is at {label}: when is the interview?</h4>
        <p className="muted small">
          Optional. With a date, it goes on your calendar{calendar ? " (and Outlook, when connected)" : ""} and you get a reminder the day
          before. Skip if it is not set yet: you can add it later from {app.candidateName}&apos;s jobs.
        </p>
        <div className="row interview-date">
          <input type="date" aria-label="Interview date" value={form.day} onChange={(e) => { set({ day: e.target.value }); }} />
          <StartTime value={form.time} onChange={(time) => { set({ time }); }} label="Interview time" />
          <select aria-label="How long" value={form.minutes} onChange={(e) => { set({ minutes: Number(e.target.value) }); }}>
            {LENGTHS.map((m) => <option key={m} value={m}>{lasting(m)}</option>)}
          </select>
          <span className="row" role="group" aria-label="How">
            {MODES.map((m) => (
              <button key={m.value} type="button" className="choice-pill" aria-pressed={form.mode === m.value} onClick={() => { set({ mode: m.value }); }}>{m.label}</button>
            ))}
          </span>
        </div>
        {errors.startsAt && <small className="error" role="alert">{errors.startsAt}</small>}
        {clash ? (
          <div className="warning" role="alert">
            <p>You are busy then:</p>
            <ul>
              {clashes.map((c, i) => <li key={i}>{c.title}, {formatWhen(c.startsAt)}</li>)}
              {busy.map((b) => <li key={b}>{b}</li>)}
            </ul>
            <p className="small">Change the time, or add it anyway.</p>
          </div>
        ) : (
          <SaveError error={save.error} shown={["startsAt"]} onReload={onClose} />
        )}
        <div className="row">
          {clash ? (
            <button type="button" className="primary" disabled={save.isPending} onClick={() => { save.mutate(true); }}>{save.isPending ? "Adding…" : "Add it anyway"}</button>
          ) : (
            <button type="submit" className="primary" disabled={save.isPending || !form.day || me.isPending}>{save.isPending ? "Adding…" : "Add to my calendar"}</button>
          )}
          <button type="button" disabled={save.isPending} onClick={onClose}>{more > 0 ? "Skip" : "Skip, no date yet"}</button>
          {more > 0 && onSkipRest && <button type="button" className="link" disabled={save.isPending} onClick={onSkipRest}>Skip all {more + 1}</button>}
        </div>
      </form>
    </section>
  );
}

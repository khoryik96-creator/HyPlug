import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { type Permission, type Schemas } from "../../api/client";
import { notesKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { notificationsKey } from "../Notifications";
import { todayKey } from "../today/todayModel";
import { withNames } from "./bolaNames";
import { useMarkOffer, usePressOnce, usePutOnCalendar } from "./bolaPress";
import { type About, PLACEHOLDER_MINUTES, placeholder, setReminder } from "./bolaRemindMe";

type Action = Schemas["AssistantAction"];

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

const SET = "Reminder set";
const BOTH = "Reminder set · on your calendar";

/** Whether the role may set it: a reminder is a task too, which a role without tasks cannot be given. */
const maySet = (kind: Action["kind"], permissions: Permission[]) =>
  kind === "remind_me" ? permissions.includes("automations.tasks:update")
    : permissions.includes("notes:create") && permissions.includes("automations.tasks:read");

/**
 * A reminder Bola offers, about a candidate or anything else (1.234.0). One
 * press sets the reminder and puts a placeholder on the recruiter's calendar,
 * always, when they may use it (1.253.11). The reminder is what matters: it is
 * marked done as soon as it is set, before the calendar is tried, so it is
 * never set twice; a placeholder that fails leaves it set, and the card says
 * so and offers Add to calendar, which tries only that. The placeholder and
 * its mark are the server's, made together and once an offer, so a lost answer
 * or a second device never makes another.
 */
export function BolaReminder({ a, answerId, index, people, permissions }: { a: Action; answerId: string; index: number; people: Schemas["AssistantPerson"][]; permissions: Permission[] }) {
  const client = useQueryClient();
  const press = usePressOnce();
  const mark = useMarkOffer(answerId, index);
  const put = usePutOnCalendar(answerId, index);
  // The note just made for a candidate's reminder, which its placeholder goes with.
  const noteId = useRef<string>(undefined);
  // What this card did, when the answer could not be marked with it.
  const [here, setHere] = useState<"set" | "both" | null>(null);
  const about: About | null = a.kind === "remind"
    ? { candidateId: a.candidateId, name: people.find((p) => p.candidateId === a.candidateId)?.name ?? null } : null;
  const reminder = { ...a, text: withNames(a.text, people) };
  const mayCalendar = permissions.includes("calendars:use");

  const withNote = () => (noteId.current ? { noteId: noteId.current } : {});
  const toCalendar = async () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone; // their own clock, as the calendar shows it
    await put({ event: placeholder(reminder, zone, about), ...withNote() });
    setHere("both");
  };
  const set = useMutation({
    mutationFn: async () => {
      noteId.current = await setReminder(reminder);
      setHere("set");
      for (const queryKey of [["tasks"], todayKey, notificationsKey]) void client.invalidateQueries({ queryKey });
      if (about) void client.invalidateQueries({ queryKey: notesKey("candidate", about.candidateId) });
      const done = { said: SET, ...withNote(), ...(mayCalendar ? { onCalendar: false } : {}) };
      const marked = await mark(done);
      if (!mayCalendar) return;
      try {
        await toCalendar();
      } catch { // set all the same: the card says what is missing
        if (!marked) await mark(done);
      }
    },
  });
  const add = useMutation({ mutationFn: toCalendar });

  const onCalendar = here === "both" || a.onCalendar === true;
  const done = onCalendar ? BOTH : a.done ?? (here ? SET : null);
  const missing = Boolean(done) && !onCalendar && mayCalendar && (here === "set" || a.onCalendar === false);
  return (
    <li className="bola-action">
      <p className="bola-action-what">
        Remind you on {a.due ? day(a.due) : "the day"}{a.at ? <> at {a.at}</> : null}
        {about ? <> about <a href={`#/candidates/${about.candidateId}`}>{about.name ?? "this candidate"}</a></> : null}
      </p>
      <p className="bola-action-text">{reminder.text}</p>
      {set.isPending ? <button type="button" className="secondary small" disabled>Working…</button>
        : done ? <p className="bola-action-done" role="status">✓ {done}</p>
          : maySet(a.kind, permissions) ? <>
            {mayCalendar && <p className="bola-action-also">Goes on your calendar too, {a.at ? `for ${String(PLACEHOLDER_MINUTES)} minutes` : "all day (you still show as free)"}.</p>}
            <button type="button" className="secondary small" onClick={() => { press(set); }}>Set reminder</button>
          </> : <p className="muted small">Your role cannot set reminders.</p>}
      {missing && !set.isPending && <div className="bola-action-missed">
        <p>It could not go on your calendar.</p>
        <button type="button" className="secondary small" disabled={add.isPending} onClick={() => { press(add); }}>{add.isPending ? "Working…" : "Add to calendar"}</button>
      </div>}
      <ErrorMessage error={set.error ?? (onCalendar ? null : add.error)} fields />
    </li>
  );
}

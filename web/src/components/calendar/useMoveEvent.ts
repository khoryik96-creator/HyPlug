// Saving a meeting moved or stretched on the calendar (1.173.0): your own
// appointment (and so its Outlook copy: attendees are sent the new time, as
// Outlook asks first), or an interview (its holds and invitation move with
// it; an interviewer busy then is asked about, as when rescheduling it).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { api, ApiError, type Schemas, unwrap } from "../../api/client";
import { movable } from "./blockMove";

type Event = Schemas["CalendarEvent"];
type Move = { event: Event; start: Date; end: Date };

/** The person said no to sending the new time: nothing is saved, and nothing said. */
class NotMoved extends Error {}

async function moveAppointment({ event, start, end }: Move, ask: (question: string) => boolean) {
  const invited = event.attendees.length;
  if (invited > 0 && !ask(`Send the new time to ${invited === 1 ? "its attendee" : `its ${String(invited)} attendees`}? Outlook sends them an update.`)) {
    throw new NotMoved();
  }
  return unwrap(await api.PUT("/v1/calendar/events/{eventId}", {
    params: { path: { eventId: event.id } },
    // As it was, at its new time: notes left out of notesHtml keep Outlook's body as it is.
    body: {
      title: event.title, notes: event.notes, location: event.location, startsAt: start.toISOString(), endsAt: end.toISOString(),
      timeZone: event.timeZone, allDay: false, teams: event.teams, version: event.version,
      // As they were, their names too.
      attendees: event.attendees.map((a) => ({ email: a.email, ...(a.name ? { name: a.name } : {}), ...(a.optional ? { optional: true } : {}) })),
    },
  }));
}

async function moveInterview({ event, start, end }: Move, ask: (question: string) => boolean) {
  const interviewId = event.sourceId ?? "";
  const path = { params: { path: { interviewId } } };
  const interview = unwrap(await api.GET("/v1/interviews/{interviewId}", path));
  const body = { version: interview.version, startsAt: start.toISOString(), durationMinutes: Math.round((end.getTime() - start.getTime()) / 60_000) };
  try {
    return unwrap(await api.PATCH("/v1/interviews/{interviewId}", { ...path, body }));
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "INTERVIEW_CLASH")) throw error;
    if (!ask(`${error.message} Move the interview anyway?`)) throw new NotMoved();
    return unwrap(await api.PATCH("/v1/interviews/{interviewId}", { ...path, body: { ...body, ignoreClashes: true } }));
  }
}

/**
 * move saves a meeting's new time; shown lays the meetings out with the ones
 * being saved at their new time already (back where they were if it fails).
 */
export function useMoveEvent(ask: (question: string) => boolean = (q) => window.confirm(q)) {
  const client = useQueryClient();
  // Meetings being saved, at their new time: busy while the save is under
  // way (moved again only once it is done), then with the version it saved
  // until the calendar is read again (a second move must not send the old one).
  const [saving, setSaving] = useState<Record<string, { startsAt: string; endsAt: string; version?: number }>>({});
  const busy = useRef(new Set<string>()); // set at once, so a key held down sends one move at a time
  const save = useMutation({
    mutationFn: async (m: Move) => (movable(m.event) === "interview" ? moveInterview(m, ask) : moveAppointment(m, ask)),
    onMutate: (m) => { setSaving((s) => ({ ...s, [m.event.id]: { startsAt: m.start.toISOString(), endsAt: m.end.toISOString() } })); },
    onSuccess: (saved, m) => {
      // An appointment answers with its new version; an interview's hold moves on its own.
      const version = movable(m.event) === "appointment" ? saved.version : undefined;
      setSaving((s) => {
        const was = s[m.event.id];
        return was ? { ...s, [m.event.id]: { ...was, version } } : s;
      });
    },
    onSettled: async (_data, _error, m) => {
      busy.current.delete(m.event.id); // moved again from here, with the version it saved
      await client.invalidateQueries({ queryKey: ["calendar"] });
      setSaving((s) => Object.fromEntries(Object.entries(s).filter(([id]) => id !== m.event.id)));
    },
  });
  const error = save.error instanceof NotMoved ? null : save.error;
  return {
    move: (event: Event, start: Date, end: Date) => {
      if (busy.current.has(event.id)) return;
      busy.current.add(event.id);
      save.mutate({ event, start, end });
    },
    shown: (events: Event[]) => events.map((e) => {
      const s = saving[e.id];
      return s ? { ...e, startsAt: s.startsAt, endsAt: s.endsAt, version: s.version ?? e.version } : e;
    }),
    error,
  };
}

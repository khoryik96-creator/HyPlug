// Changing an appointment that has moved on since it was read: Outlook (or
// another window) changed it meanwhile. A saved edit is laid on top of it as it
// is by now, so it is never lost, and undoes nothing it did not touch.
import { api, ApiError, type Schemas, unwrap } from "../../api/client";
import { joinLocation, splitLocation } from "./meeting";

type Event = Schemas["CalendarEvent"];
type Input = Schemas["CalendarEventInput"];
type Person = Schemas["CalendarAttendee"];

const isStale = (error: unknown) => error instanceof ApiError && error.code === "CONFLICT_STALE_VERSION";
const read = async (eventId: string) => unwrap(await api.GET("/v1/calendar/events/{eventId}", { params: { path: { eventId } } }));

const address = (person: Person) => person.email.toLowerCase();
const samePerson = (a: Person, b: Person) => address(a) === address(b) && Boolean(a.optional) === Boolean(b.optional);
const sameTime = (a: string, b: string) => Date.parse(a) === Date.parse(b);
/** A location as the form gives it back when nobody touches it. */
const asForm = (location: string) => { const { place, online, link } = splitLocation(location); return joinLocation(place, online, link); };

/** What was changed of `was` in `mine`, on top of the appointment as it is `now`: field by field, person by person. */
export function onTopOf(now: Event, was: Event, mine: Input): Input {
  const moved = !sameTime(mine.startsAt, was.startsAt) || !sameTime(mine.endsAt, was.endsAt) || mine.allDay !== was.allDay || mine.timeZone !== was.timeZone;
  const when = moved ? mine : now;
  const changed = mine.attendees.filter((p) => !was.attendees.some((q) => samePerson(p, q)));
  const kept = now.attendees.filter((p) => !changed.some((q) => address(p) === address(q))
    && (mine.attendees.some((q) => address(p) === address(q)) || !was.attendees.some((q) => address(p) === address(q))));
  const written = mine.notesHtml !== undefined || (mine.notes ?? "") !== was.notes;
  return {
    title: mine.title === was.title ? now.title : mine.title,
    location: asForm(mine.location ?? "") === asForm(was.location) ? now.location : mine.location ?? "",
    startsAt: when.startsAt, endsAt: when.endsAt, timeZone: when.timeZone, allDay: when.allDay,
    teams: mine.teams || now.teams,
    ...(written ? { notes: mine.notes ?? "", ...(mine.notesHtml === undefined ? {} : { notesHtml: mine.notesHtml }) } : { notes: now.notes }),
    attendees: [...kept, ...changed],
  };
}

/** Saves an appointment read as `was`. */
export async function saveChange(was: Event, mine: Input): Promise<Event> {
  const put = async (version: number, body: Input) => unwrap(await api.PUT("/v1/calendar/events/{eventId}", {
    params: { path: { eventId: was.id } }, body: { ...body, version },
  }));
  try {
    return await put(was.version, mine);
  } catch (error) {
    if (!isStale(error)) throw error;
    const now = await read(was.id);
    return put(now.version, onTopOf(now, was, mine));
  }
}

/** Cancels an appointment, or sends it to Outlook once more. */
export async function act(event: Event, kind: "cancel" | "retry"): Promise<Event> {
  const path = kind === "cancel" ? "/v1/calendar/events/{eventId}/cancel" : "/v1/calendar/events/{eventId}/retry";
  const post = async (version: number) => unwrap(await api.POST(path, { params: { path: { eventId: event.id } }, body: { version } }));
  try {
    return await post(event.version);
  } catch (error) {
    if (!isStale(error)) throw error;
    return post((await read(event.id)).version);
  }
}

/** Sends an invite to Outlook once more, as it is in HyPlug: an interview's invitation through its interview. */
export async function sendAgain(event: Event): Promise<void> {
  if (event.source !== "interview_invitation") {
    await act(event, "retry");
    return;
  }
  const path = { params: { path: { interviewId: event.sourceId ?? "" } } };
  const { version } = unwrap(await api.GET("/v1/interviews/{interviewId}", path));
  // It keeps its own Teams meeting and reminder: they are chosen with the first one.
  unwrap(await api.POST("/v1/interviews/{interviewId}/outlook-invitation", { ...path, body: { version, teams: event.teams, reminderMinutes: 15 } }));
}

/** Whether an invite can be sent again: one waiting for Outlook goes by itself. */
export function canSendAgain(event: Event, canSendInterviews: boolean): boolean {
  return (event.syncStatus === "failed" || event.syncStatus === "conflict") && event.source !== "outlook"
    && (event.source !== "interview_invitation" || canSendInterviews);
}

/** Whether people are waiting for it: a reminder or placeholder of your own has none. */
export const hasPeople = (event: Event): boolean => event.attendees.length > 0 || event.source === "interview_invitation";

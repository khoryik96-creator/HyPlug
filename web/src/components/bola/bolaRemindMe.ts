// The reminders Bola sets once their card is pressed (1.234.0): "remind me on
// Thursday to talk about the Q1 plan" is a task of the recruiter's own on that
// day; one about a candidate is a note on them that reminds of itself that
// day. Either then gets a placeholder on the recruiter's calendar, when they
// may use it (1.253.11): at the time they said (30 minutes), else the whole
// day, shown as free so it never takes their booking slots.
import { api, type Schemas, unwrap } from "../../api/client";
import { nextDay, wallTime } from "../calendar/dates";
import { dateMark } from "../noteDates";

type Action = Schemas["AssistantAction"];
/** The candidate a reminder is about (name: null when the recruiter may not see it). */
export type About = { candidateId: string; name: string | null };

export const PLACEHOLDER_MINUTES = 30;
const MOST = 200; // a task's and an event's title

/** The placeholder's title: a candidate's reminder names them, unless its words already do. */
function eventTitle(text: string, about: About | null): string {
  const name = about?.name;
  return (name && !text.toLowerCase().includes(name.toLowerCase()) ? `${name}: ${text}` : text).slice(0, MOST);
}

/** The placeholder's notes: whose reminder it is, with the candidate's page in HyPlug. */
function eventNotes(about: About | null): string {
  const said = "A reminder Bola set for you.";
  return about ? `${said}\n${about.name ?? "The candidate"}: ${window.location.origin}/#/candidates/${about.candidateId}` : said;
}

/** The calendar placeholder of either reminder: its words, on its day (zone: the recruiter's time zone). */
export function placeholder(a: Pick<Action, "text" | "due" | "at">, zone: string, about: About | null = null): Schemas["CalendarEventInput"] {
  const due = a.due ?? "";
  const from = wallTime(`${due}T${a.at ?? "00:00"}`, zone);
  const to = a.at ? new Date(from.getTime() + PLACEHOLDER_MINUTES * 60_000) : wallTime(`${nextDay(due)}T00:00`, zone);
  return {
    title: eventTitle(a.text, about), startsAt: from.toISOString(), endsAt: to.toISOString(), timeZone: zone,
    allDay: !a.at, free: !a.at, teams: false, attendees: [], notes: eventNotes(about),
  };
}

/** The task's title: the time said first ("15:00 Call the client"), so Today shows it with or without the calendar. */
export function taskTitle(a: Pick<Action, "text" | "at">): string {
  return `${a.at ? `${a.at} ` : ""}${a.text}`.slice(0, MOST);
}

/**
 * The note of a candidate's reminder: its words; with a time, the day (as /date writes it) and the
 * time before them ("📅 24 Dec 2026 15:00 Chase for documents"). Its task is titled by the note's
 * words without the day: "Reminder: 15:00 Chase for documents", also after the note is edited.
 */
export function reminderNote(a: Pick<Action, "text" | "due" | "at">): string {
  return a.at && a.due ? `${dateMark(a.due)} ${a.at} ${a.text}` : a.text;
}

/** Sets the reminder itself (a.text: its words with the people's names, as the card shows them). */
export async function setReminder(a: Action): Promise<void> {
  if (a.kind === "remind") {
    unwrap(await api.POST("/v1/notes", {
      body: { subjectType: "candidate", subjectId: a.candidateId, body: reminderNote(a), ...(a.due ? { reminders: [a.due] } : {}) },
    }));
  } else {
    unwrap(await api.POST("/v1/tasks", { body: { title: taskTitle(a), dueOn: a.due ?? "" } }));
  }
}

/** Puts the reminder's placeholder on the recruiter's calendar, on their own clock (the zone the calendar shows). */
export async function putOnCalendar(a: Action, about: About | null): Promise<void> {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  unwrap(await api.POST("/v1/calendar/events", { body: placeholder(a, zone, about) }));
}

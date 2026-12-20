// Bola's Remind me (1.234.0): "remind me on Thursday to talk about the Q1
// plan". Pressed, it adds a task of the recruiter's own on that day (Today
// lists it, and Bola nudges about it) and, when they may use the calendar, a
// placeholder there: at the time they said (30 minutes), else the whole day.
import { api, type Schemas, unwrap } from "../../api/client";
import { nextDay, wallTime } from "../calendar/dates";

type Action = Schemas["AssistantAction"];

const PLACEHOLDER_MINUTES = 30;

/** The calendar placeholder for a reminder: its words, on its day (zone: the recruiter's time zone). */
export function placeholder(a: Pick<Action, "text" | "due" | "at">, zone: string): Schemas["CalendarEventInput"] {
  const due = a.due ?? "";
  const from = wallTime(`${due}T${a.at ?? "00:00"}`, zone);
  const to = a.at ? new Date(from.getTime() + PLACEHOLDER_MINUTES * 60_000) : wallTime(`${nextDay(due)}T00:00`, zone);
  return {
    title: a.text.slice(0, 200), startsAt: from.toISOString(), endsAt: to.toISOString(), timeZone: zone,
    allDay: !a.at, teams: false, attendees: [], notes: "A reminder Bola set for you.",
  };
}

/** The task's title: the time said first ("15:00 Call the client"), so Today shows it with or without the calendar. */
export function taskTitle(a: Pick<Action, "text" | "at">): string {
  return `${a.at ? `${a.at} ` : ""}${a.text}`.slice(0, 200);
}

/**
 * Sets the reminder (its words with the people's names, as the card shows them): the task, then the
 * placeholder when asked for. What the card then says: the task is the reminder, so a placeholder
 * that could not be made does not undo it.
 */
export async function remindMe(a: Action, calendar: { zone: string } | null): Promise<string> {
  unwrap(await api.POST("/v1/tasks", { body: { title: taskTitle(a), dueOn: a.due ?? "" } }));
  if (!calendar) return "Reminder set";
  try {
    unwrap(await api.POST("/v1/calendar/events", { body: placeholder(a, calendar.zone) }));
    return "Reminder set · on your calendar";
  } catch {
    return "Reminder set · it could not go on your calendar";
  }
}

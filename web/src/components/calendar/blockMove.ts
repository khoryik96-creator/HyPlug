// Moving and stretching a meeting on the Day and Week calendars (1.173.0), as
// Outlook does: drag a meeting to another time or day, or drag its bottom
// edge to make it longer or shorter, in steps of 15 minutes.
import type { Schemas } from "../../api/client";
import { addDays } from "./dates";

type Event = Schemas["CalendarEvent"];

export const STEP_MINUTES = 15;
const MINUTE = 60_000;

/** Pixels dragged as whole 15-minute steps, at rowHeight pixels an hour. */
export function stepsFor(pixels: number, rowHeight: number): number {
  const steps = Math.round((pixels / rowHeight) * (60 / STEP_MINUTES));
  return steps === 0 ? 0 : steps; // never -0
}

/**
 * A meeting's new start and end: moved by steps of 15 minutes and days (its
 * length kept, the same wall-clock time on another day), or stretched (its
 * end only, never shorter than one step).
 */
export function movedTimes(startsAt: string, endsAt: string, steps: number, days: number, stretch: boolean): { start: Date; end: Date } {
  const start = new Date(startsAt), end = new Date(endsAt);
  if (stretch) {
    const longer = new Date(end.getTime() + steps * STEP_MINUTES * MINUTE);
    const least = new Date(start.getTime() + STEP_MINUTES * MINUTE);
    return { start, end: longer < least ? least : longer };
  }
  const length = end.getTime() - start.getTime();
  const moved = addDays(new Date(start.getTime() + steps * STEP_MINUTES * MINUTE), days);
  return { start: moved, end: new Date(moved.getTime() + length) };
}

export type Movable = "appointment" | "interview" | null;

/**
 * Whether a meeting can be moved here, and how: your own appointments (and
 * so their Outlook copy), and interviews (from their hold or invitation:
 * moving the interview moves every copy). Not a meeting made in Outlook (it
 * moves there), a call a candidate booked (rescheduled from the booking), an
 * all-day or cancelled one.
 */
export function movable(event: Event, interviews = true): Movable {
  if (event.allDay || event.status !== "active") return null;
  if (event.source === "local" && event.editable) return "appointment";
  if ((event.source === "interview" || event.source === "interview_invitation") && event.sourceId) return interviews ? "interview" : null;
  return null;
}

/** Why a meeting cannot be moved here, for its tooltip ("" when it can); interviews: whether the user may reschedule them. */
export function whyFixed(event: Event, interviews = true): string {
  if (movable(event, interviews) || event.allDay || event.status !== "active") return "";
  if (event.source === "outlook") return "Made in Outlook: move it there";
  if (event.source === "booking") return "Booked by the candidate: reschedule it from the booking";
  if (event.source === "interview" || event.source === "interview_invitation") return "Only those who may schedule interviews move them";
  return "";
}

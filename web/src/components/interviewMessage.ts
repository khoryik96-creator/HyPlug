// An interview's message to the candidate, and what of it is kept with the
// interview as its instructions.
import { type Schemas } from "../api/client";
import { bodyText } from "./calendar/ComposeBody";
import { plainToHtml } from "./clientEmail/richText";

export type Invitation = Schemas["InterviewInvitation"];

/** The candidate has an invitation, or it is on its way or stuck: a change of the interview is sent with it. */
export const stands = (invitation: Invitation | undefined): boolean => Boolean(invitation) && invitation?.status !== "none" && invitation?.status !== "cancelled";

/** Sent again, an invitation is as it was made: its Teams meeting and reminders are chosen with the first one. */
export const sentAgain = (version: number): Schemas["InterviewInvitationInput"] => ({ version, teams: false, reminderMinutes: 15 });

/** A text as an interview's instructions hold it. */
export const asInstructions = (text: string): string | null => text.trim().slice(0, 2000) || null;

/**
 * The interview's instructions (`was`) once its message was changed from
 * `opened` to `written`: what now stands in their place, or the whole text.
 * undefined leaves them: a template's message is not kept as the instructions,
 * as it says a time and a place that change with the interview.
 */
export function instructionsAfter(was: string | null, opened: string, written: string): string | null | undefined {
  const [before, now] = [bodyText(opened), bodyText(written)];
  const said = bodyText(plainToHtml(was ?? ""));
  if (!said) return before ? undefined : asInstructions(now);
  const rest = before.startsWith(said) ? before.slice(said.length) : "";
  return asInstructions(rest && now.endsWith(rest) ? now.slice(0, now.length - rest.length) : now);
}

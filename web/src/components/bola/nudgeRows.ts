// Bola's nudges (1.233.0): what on the recruiter's own Today list needs them
// now, from HyPlug's records alone (no AI): follow-ups due (their tasks due
// today or before, and leads' follow-ups due today), possible candidates for
// their jobs nobody has looked at yet, and people HyPlug already had who are
// worth a call again for one (1.278.0).
import type { TodayItem } from "../today/todayModel";

export type Nudges = { follow: TodayItem[]; matches: TodayItem[]; again: TodayItem[] };

/** The Today kinds nudges come from: Bola asks for these alone, so better-ranked rows never push them past the list's 30. */
export const NUDGE_KINDS = ["task", "lead_follow_up", "possible_match", "call_again"] as const;

/** The Today rows Bola nudges about, best first as the list has them (today: the day, year-month-day). */
export function nudgesOf(items: readonly TodayItem[], today: string): Nudges {
  return {
    follow: items.filter((it) => (it.kind === "task" && it.due !== undefined && it.due <= today) || it.kind === "lead_follow_up"),
    matches: items.filter((it) => it.kind === "possible_match"),
    again: items.filter((it) => it.kind === "call_again"),
  };
}

const plural = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

/** "2 follow-ups due · possible candidates for 1 job · people worth a call again for 2 jobs"; empty with nothing to say. */
export function nudgeLine({ follow, matches, again }: Nudges): string {
  return [
    follow.length > 0 ? `${plural(follow.length, "follow-up", "follow-ups")} due` : "",
    matches.length > 0 ? `possible candidates for ${plural(matches.length, "job", "jobs")}` : "",
    again.length > 0 ? `people worth a call again for ${plural(again.length, "job", "jobs")}` : "",
  ].filter(Boolean).join(" · ");
}

/**
 * A nudge's identity: its row's key and, when it has one, the day it is due. A lead's row keeps its key
 * from one follow-up to the next (and when it is moved on), so its next follow-up is a new nudge.
 */
export const nudgeId = (it: TodayItem) => (it.due ? `${it.key}@${it.due}` : it.key);

/** The nudges' ids. */
export const nudgeKeys = ({ follow, matches, again }: Nudges) => [...follow, ...matches, ...again].map(nudgeId);

/** The ids of those the recruiter has not seen in Bola yet, in a steady order (not the list's). */
export const unseenIds = (n: Nudges, seen: readonly string[]) => nudgeKeys(n).filter((k) => !seen.includes(k)).sort();

/** How many of them the recruiter has not seen in Bola yet. */
export const unseenCount = (n: Nudges, seen: readonly string[]) => unseenIds(n, seen).length;

export type BubbleAt = { left: number; top?: number; bottom?: number };

const BUBBLE_W = 300, GAP = 10, EDGE = 16;

/**
 * Where the nudge bubble goes (fixed, 300px wide): under the ball and under the top bar (on a phone the
 * search has a row of its own there), or above the ball when it was thrown into the window's lower half.
 */
export function bubbleAt(ball: { top: number; bottom: number; left: number; width: number }, win: { w: number; h: number }, barBottom: number): BubbleAt {
  const left = Math.max(EDGE, Math.min(win.w - EDGE - BUBBLE_W, ball.left + ball.width / 2 - BUBBLE_W / 2));
  if (ball.top > win.h / 2) return { left, bottom: win.h - ball.top + GAP };
  return { left, top: Math.max(ball.bottom + GAP, barBottom + GAP / 2) };
}

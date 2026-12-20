// Bola's nudges (1.233.0): what on the recruiter's own Today list needs them
// now, from HyPlug's records alone (no AI): follow-ups due (their tasks due
// today or before, and leads' follow-ups due today) and possible candidates
// for their jobs nobody has looked at yet.
import type { TodayItem } from "../today/todayModel";

export type Nudges = { follow: TodayItem[]; matches: TodayItem[] };

/** The Today rows Bola nudges about, best first as the list has them (today: the day, year-month-day). */
export function nudgesOf(items: readonly TodayItem[], today: string): Nudges {
  return {
    follow: items.filter((it) => (it.kind === "task" && it.due !== undefined && it.due <= today) || it.kind === "lead_follow_up"),
    matches: items.filter((it) => it.kind === "possible_match"),
  };
}

const plural = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

/** "2 follow-ups due · possible candidates for 1 job"; empty with nothing to say. */
export function nudgeLine({ follow, matches }: Nudges): string {
  return [
    follow.length > 0 ? `${plural(follow.length, "follow-up", "follow-ups")} due` : "",
    matches.length > 0 ? `possible candidates for ${plural(matches.length, "job", "jobs")}` : "",
  ].filter(Boolean).join(" · ");
}

/** The rows' keys (a row is the same nudge as long as its key is). */
export const nudgeKeys = ({ follow, matches }: Nudges) => [...follow, ...matches].map((it) => it.key);

/** How many of them the recruiter has not seen in Bola yet. */
export const unseenCount = (n: Nudges, seen: readonly string[]) => nudgeKeys(n).filter((k) => !seen.includes(k)).length;

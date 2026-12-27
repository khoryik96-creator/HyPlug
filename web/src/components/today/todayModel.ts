// The dashboard's Today list (1.191.0): its rows' colours, tags and counts,
// as plain functions (the list itself comes from GET /v1/today).
import type { Schemas } from "../../api/client";

export type TodayList = Schemas["TodayList"];
export type TodayItem = Schemas["TodayItem"];
export type TodayCategory = Schemas["TodayCategory"];
export type TodayFinished = Schemas["TodayFinished"];
export type Filter = TodayCategory | "all";

/** The list's queries: ["today", filter] each. */
export const todayKey = ["today"] as const;
/** The Archive's pages: apart from the list's, whose rows leave at once (without). */
export const archiveKey = ["today-archive"] as const;
/** Where the Archive opens (1.259.0). */
export const ARCHIVE = "#/today/archive";

export const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" }, { id: "candidates", label: "Candidates" }, { id: "clients", label: "Clients" },
  { id: "approvals", label: "Approvals" }, { id: "tasks", label: "Tasks" },
];

/** The tag's colour: red about to lapse, blue the client answered, green new (an applicant, someone Bola found, worth a call again or a pitch), purple an interview, amber gone quiet, grey yours to do. */
const TONE: Record<Schemas["TodayKind"], string> = {
  offer_ends: "urgent", client_answer: "client", new_applicant: "new", interview: "today",
  possible_match: "new", call_again: "new", lead_pitch: "new", client_quiet: "quiet", no_feedback: "quiet", interview_quiet: "quiet",
  offer_approval: "you", mention: "you", task: "you", feedback_due: "you", automation_approval: "you", lead_follow_up: "you",
};
export const tone = (it: Pick<TodayItem, "kind">) => TONE[it.kind];

/**
 * The tag: an interview's says when, in the agency's time zone as the line
 * under it does ("Interview 2:30 pm", "Interview tomorrow", "Interview Mon 21 Dec").
 */
export function tag(it: TodayItem, now: number, timeZone?: string): string {
  if (it.kind !== "interview") return it.label;
  const at = new Date(it.at);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }); // 2026-12-13
  const days = Math.round((Date.parse(day.format(at)) - Date.parse(day.format(new Date(now)))) / 86_400_000);
  if (days <= 0) return `${it.label} ${new Intl.DateTimeFormat(undefined, { timeZone, hour: "numeric", minute: "2-digit" }).format(at)}`;
  return `${it.label} ${days === 1 ? "tomorrow" : new Intl.DateTimeFormat(undefined, { timeZone, weekday: "short", day: "numeric", month: "short" }).format(at)}`;
}

/** The dashed hint under a row with a draft ready. */
export function draftHint(it: TodayItem): string | null {
  const d = it.draft;
  if (!d || it.action.kind === "send_follow_up") return null; // a lead's note is drafted on Leads › Today
  if (it.kind === "client_answer") {
    const first = it.action.label.replace(/^Tell /, "");
    return `Message to ${first} ready: "${clip(opening(d.body), 60)}"`;
  }
  if (!d.contactId) return "Chaser drafted (the job has no client contact yet)";
  return it.kind === "client_quiet" ? `Chaser drafted: "${clip(opening(d.body), 60)}"` : `Chaser drafted for ${d.contactName ?? "the client"}`;
}

/** A message's first words after its greeting. */
function opening(body: string): string {
  const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);
  const greeting = lines[0] ?? "";
  return [greeting, lines[1] ?? ""].join(" ").trim();
}

/** At most n letters, ending on a whole word. */
function clip(s: string, n: number): string {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > n / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export type Gone = Schemas["TodayChoice"];

/** A lead's follow-up the person may work on: its Done, Later and Stop are the lead's own (its Done counts as sent). */
export const leadsOwn = (it: TodayItem) => it.kind === "lead_follow_up" && it.choices.includes("later");

/** Whether pressing it finishes the row: it goes to the Archive, under "Done today" at once. */
export const finishes = (gone: Gone) => gone === "done" || gone === "not_a_fit";

/** The row as "Done today" lists it until the server's own words come. */
function finished(it: TodayItem, gone: Gone): TodayFinished {
  const now = new Date().toISOString();
  const how = gone === "not_a_fit" ? gone : leadsOwn(it) ? "sent" : "done";
  return { key: it.key, kind: it.kind, label: it.label, title: it.title, how, doneAt: now, day: now.slice(0, 10), href: it.action.href, gone: false, canPutBack: how === "done" };
}

/**
 * The list with a row taken off at once (before the server answers): the
 * counts lose it, done today gains it, and a row put off until another day
 * counts as put off. A list filtered to another kind keeps its rows.
 */
export function without(list: TodayList, it: TodayItem, gone: Gone, untilTomorrow: boolean): TodayList {
  const done = finishes(gone);
  const listed = list.items.some((x) => x.key === it.key);
  return {
    ...list,
    items: list.items.filter((x) => x.key !== it.key),
    total: listed ? Math.max(0, list.total - 1) : list.total,
    counts: { ...list.counts, all: Math.max(0, list.counts.all - 1), [it.category]: Math.max(0, list.counts[it.category] - 1) },
    done: done ? [finished(it, gone), ...list.done] : list.done,
    doneToday: list.doneToday + (done ? 1 : 0),
    totalToday: done ? list.totalToday : Math.max(0, list.totalToday - 1),
    putOff: list.putOff + (gone === "later" && untilTomorrow ? 1 : 0),
  };
}

/** "updated just now", "updated 5 minutes ago". */
export function updated(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "updated just now";
  return `updated ${minutes === 1 ? "a minute" : `${String(minutes)} minutes`} ago`;
}

/** What a finished row says of itself beside its time, when it was not simply done. */
export const HOW: Record<TodayFinished["how"], string | null> = { done: null, sent: "Sent", not_a_fit: "Not a fit" };

/** A row's words in one line (its name for screen readers). */
export const plainTitle = (it: { title: { text: string }[] }) => it.title.map((t) => t.text).join("");

/** A day of the Archive: "Today", "Yesterday", "Fri 19 Dec" (the agency's days: today is the server's). */
export function dayTitle(day: string, today: string): string {
  const back = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  if (back === 0) return "Today";
  if (back === 1) return "Yesterday";
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
}

/** When on that day, on the agency's clock, as the rows write times: "2:31 PM". */
export const clockAt = (iso: string, timeZone?: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();

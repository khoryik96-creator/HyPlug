// What "where they are now" (1.186.0) reads from what the page already loads:
// the jobs a candidate is on now, each one's next interview, and the last
// time someone was in touch with them. Never a note's words, nor any salary.
import type { Schemas } from "../api/client";

type Application = Schemas["Application"];
type Interview = Schemas["Interview"];
type Note = Schemas["Note"];
type Email = Schemas["Email"];

/** Chips shown before "+N more". */
export const SHOWN_JOBS = 2;

// Furthest along first: an offer before an interview before a CV sent.
const ORDER: Schemas["Stage"][] = ["offer", "interview", "submitted", "screening", "applied"];

// A job filled (by someone else) or closed (cancelled or lost) takes no one on: an application left open there is over.
const OVER: readonly (Schemas["JobStatus"] | undefined)[] = ["filled", "closed"];

/**
 * The jobs they are on now (not placed, rejected or withdrawn, on a job still open or on hold):
 * furthest along first, then the latest moved.
 */
export function liveApplications(items: readonly Application[]): Application[] {
  return items
    .filter((a) => ORDER.includes(a.stage) && !OVER.includes(a.jobStatus))
    .sort((x, y) => ORDER.indexOf(x.stage) - ORDER.indexOf(y.stage) || y.stageChangedAt.localeCompare(x.stageChangedAt));
}

/** The soonest interview still to come (scheduled, not past), or null. */
export function nextInterview(interviews: readonly Interview[] | undefined, now: number): string | null {
  let next: string | null = null;
  for (const i of interviews ?? []) {
    if (i.status !== "scheduled" || Date.parse(i.startsAt) < now) continue;
    if (next === null || Date.parse(i.startsAt) < Date.parse(next)) next = i.startsAt;
  }
  return next;
}

// What each kind of note is called on the line. A full call (transcript) sits beside its call's own
// note, and a reference check is a talk with someone else about them: neither is contact with them.
const CONTACT_KIND: Partial<Record<Schemas["NoteKind"], string>> = {
  general: "Note", screening: "Screening call", call: "Call", update_call: "Update call", whatsapp: "WhatsApp",
  interview: "Interview", internal_interview: "Internal interview", client_meeting: "Meeting",
};

export interface Contact {
  kind: string;
  at: string;
  /** Who made it; null for a note copied from JobAdder (made there, by someone the note itself names). */
  by: string | null;
}

/**
 * The latest call, meeting, note or email recorded for them: a note's kind, when and who wrote it, never
 * what it says; an email counts once sent to one of their own addresses (not one to a client about them)
 * and not returned from there (a bounce: it never reached them).
 */
export function lastContact(notes: readonly Note[] | undefined, emails: readonly Email[] | undefined,
  addresses: readonly (string | null | undefined)[]): Contact | null {
  const theirs = new Set(addresses.flatMap((a) => (a ? [a.trim().toLowerCase()] : [])));
  const all: Contact[] = [
    ...(notes ?? []).flatMap((n): Contact[] => {
      const kind = CONTACT_KIND[n.kind];
      // A note copied from JobAdder: dated as it was written there; whoever brought it in made no contact.
      if (kind && n.importedFrom === "jobadder") return [{ kind: `${kind} from JobAdder`, at: n.createdAt, by: null }];
      return kind ? [{ kind, at: n.createdAt, by: n.authorName }] : [];
    }),
    ...(emails ?? []).flatMap((e) => {
      const bounced = new Set(e.bouncedTo.map((t) => t.trim().toLowerCase()));
      const reached = e.to.some((t) => theirs.has(t.trim().toLowerCase()) && !bounced.has(t.trim().toLowerCase()));
      return e.status === "sent" && reached ? [{ kind: "Email", at: e.sentAt ?? e.createdAt, by: e.sentByName }] : [];
    }),
  ];
  let latest: Contact | null = null;
  for (const c of all) if (latest === null || Date.parse(c.at) > Date.parse(latest.at)) latest = c;
  return latest;
}

/** How long an email just written may take to be sent before it is no longer looked at again. */
export const SENDING_WAIT = 2 * 60_000;

/** An email written in the last two minutes is still on its way (queued): look again until it is sent. */
export function justQueued(emails: readonly Email[] | undefined, now: number): boolean {
  return (emails ?? []).some((e) => e.status === "queued" && now - Date.parse(e.createdAt) < SENDING_WAIT);
}

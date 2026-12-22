// Editing a saved note (1.156.0), as plain rules: who may, which kinds, the
// sections a call was written in read back out of its note, and the
// "Edited 9 Dec by Aisyah" line. What was written, who is tagged and who
// joined change; its kind, date, writer and sensitive mark stay as logged,
// so the dashboard's counts never move.
import { ApiError, type Permission, type Schemas } from "../api/client";
import type { CallAnswers, CallList } from "./CallItems";

type Note = Schemas["Note"];

/** A whole call as recorded, and WhatsApp messages brought in, stay as they were kept. */
export const NOT_EDITABLE = new Set<Schemas["NoteKind"]>(["transcript", "whatsapp"]);

type Doing = "edit" | "delete";

/** The notes permissions an edit or delete needs, as Roles & access names them. */
const NOTE_PERMISSION: Partial<Record<Permission, string>> = {
  "notes:update": "Edit notes", "notes:delete": "Delete notes",
  "notes.any:update": "Edit anyone's notes", "notes.any:delete": "Delete anyone's notes",
};
/** Doing it to your own notes, and beside it to anyone's. */
const NEEDS: Record<Doing, { own: Permission; any: Permission }> = {
  edit: { own: "notes:update", any: "notes.any:update" },
  delete: { own: "notes:delete", any: "notes.any:delete" },
};

const theirOwn = (note: Pick<Note, "authorId">, me: string | null) => me !== null && note.authorId === me;

/**
 * The permission this person lacks to edit or delete the note, or null when they may. Editing and deleting
 * are apart (the owner: "so i can choose to allow them to edit but not delete"), each for your own
 * notes (Edit notes, Delete notes) and, with it, for anyone's (Edit anyone's notes, Delete anyone's notes).
 */
export function lacks(doing: Doing, note: Pick<Note, "authorId">, me: string | null, permissions: readonly Permission[]): Permission | null {
  const { own, any } = NEEDS[doing];
  if (!permissions.includes(own)) return own;
  return theirOwn(note, me) || permissions.includes(any) ? null : any;
}

/** Whether this person may edit the note: their own with Edit notes, anyone's with Edit anyone's notes too; never a kept call. */
export function mayEdit(note: Note, me: string | null, permissions: readonly Permission[]): boolean {
  return !NOT_EDITABLE.has(note.kind) && lacks("edit", note, me, permissions) === null;
}

/** Whether this person may delete the note (1.127.0): their own with Delete notes, anyone's with Delete anyone's notes too. */
export function mayDelete(note: Note, me: string | null, permissions: readonly Permission[]): boolean {
  return lacks("delete", note, me, permissions) === null;
}

/** "Your role can't edit notes. An admin can allow it in Settings › Roles & access (Edit notes)." */
export function notAllowedFor(doing: Doing, permission: Permission): string {
  const whose = permission === NEEDS[doing].any ? "someone else's note" : "notes";
  return `Your role can't ${doing} ${whose}. An admin can allow it in Settings › Roles & access (${NOTE_PERMISSION[permission] ?? permission}).`;
}

/**
 * Why the note's Edit (or Delete) is shown but cannot be pressed, or null. Shown so for a note that would be
 * theirs to change but for Edit notes (Delete notes) missing from their role, one that writes notes; one
 * never theirs (someone else's, a role that may not change anyone's) shows none, as before, and a kept
 * call never has Edit.
 */
export function refusedTip(doing: Doing, note: Note, me: string | null, permissions: readonly Permission[]): string | null {
  // A role that writes no notes (a viewer) changes none either: nothing to tell it.
  if ((doing === "edit" && NOT_EDITABLE.has(note.kind)) || !permissions.includes("notes:create")) return null;
  const missing = lacks(doing, note, me, permissions);
  const would = theirOwn(note, me) || permissions.includes(NEEDS[doing].any);
  return missing === NEEDS[doing].own && would ? notAllowedFor(doing, missing) : null;
}

/**
 * What to say when the server refused to edit or delete a note for lack of a notes permission (403: the
 * role changed since the page loaded), naming it as Roles & access does; null for anything else (that
 * error is shown as it is).
 */
export function notAllowedText(error: unknown, doing: Doing): string | null {
  if (!(error instanceof ApiError) || error.code !== "FORBIDDEN") return null;
  const asked = error.details.permission;
  return typeof asked === "string" && asked in NOTE_PERMISSION ? notAllowedFor(doing, asked as Permission) : null;
}

/**
 * Why a call shows the sections it was written in, not the company's (Settings › Dropdowns): their read
 * was refused for the role (no settings:read, which editing your own note does not need) or went wrong.
 * Nothing in the note is lost: what does not start a section stays with the one before it.
 */
export function sectionsNotReadText(error: unknown): string {
  return error instanceof ApiError && error.code === "FORBIDDEN"
    ? "Shown in the sections it was written in, as your role doesn't see the company's call sections. Nothing in it is lost."
    : "The company's call sections did not load, so this call shows the sections it was written in. Nothing in it is lost.";
}

/** The sections a note of this kind was written in (Settings › Dropdowns); null: written as plain text. */
export function callListOf(note: Pick<Note, "kind" | "subjectType">): CallList | null {
  const candidate = note.subjectType === "candidate";
  switch (note.kind) {
    case "screening": return candidate ? "screening_call" : null;
    case "reference": return candidate ? "reference_check" : null;
    case "update_call": return candidate ? "candidate_update_call" : "contact_update_call";
    case "internal_interview": return "candidate_internal_interview";
    case "bd_call": return "contact_bd_call";
    case "client_meeting": return "contact_client_meeting";
    case "general": case "call": case "interview": case "transcript": case "whatsapp": return null;
  }
}

/** Kinds also written as a note's text (Add a note), @ tags and all, besides in their sections on the call pages. */
const ALSO_AS_TEXT = new Set<Schemas["NoteKind"]>(["screening", "reference"]);

/**
 * Whether a note of a kind with sections is edited as its text: a screening or reference note
 * written in Add a note, with @ tags (kept and changed as tags only in the text) or not in the
 * sections (the screening questions typed as lines), so nothing in it is lost or left behind.
 */
export function writtenAsText(note: Pick<Note, "kind" | "body" | "mentions">, items: readonly { key: string; label: string }[]): boolean {
  if (!ALSO_AS_TEXT.has(note.kind)) return false;
  return note.mentions.length > 0 || Object.keys(callPartsOf(note.body, items).answers).length === 0;
}

/** The line a call logged later, or made by someone else, starts with; kept by the server as it was. */
const HELD = /^Call on \d{1,2} [A-Z][a-z]{2} \d{4} by [^\n]+\n\n/;

export interface CallParts {
  /** "Call on 8 Nov 2026 by Hafiz" (and the blank line after it), or "". */
  held: string;
  answers: CallAnswers;
  other: string;
}

/**
 * A call's note read back into its sections, the reverse of callNote: "RFL: …" lines in the list's
 * order, up to the first empty line, then the other notes. A line that starts no section (one hidden
 * or renamed since) stays with the one before it; a note not written in sections is all other notes.
 * callNote(items, answers, other) gives back the note as it was.
 */
export function callPartsOf(body: string, items: readonly { key: string; label: string }[]): CallParts {
  const held = HELD.exec(body)?.[0] ?? "";
  const rest = body.slice(held.length);
  const lines = rest.split("\n");
  const answers: CallAnswers = {};
  let current: string | null = null;
  let next = 0;
  let i = 0;
  for (; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (line === "") break;
    const k = items.findIndex((item, at) => at >= next && line.startsWith(`${item.label}: `));
    const item = items[k];
    if (item) {
      current = item.key;
      answers[current] = line.slice(item.label.length + 2);
      next = k + 1;
    } else if (current !== null) {
      answers[current] = `${answers[current] ?? ""}\n${line}`;
    } else {
      break;
    }
  }
  if (current === null) return { held, answers: {}, other: rest };
  return { held, answers, other: lines.slice(i).join("\n").replace(/^\n+/, "") };
}

/** A section's name as a call's note starts a line with it ("RFL: …"): short, starting with a letter. */
const SECTION_LINE = /^([A-Za-z][^:\n]{0,39}): /;

/**
 * The sections to edit a call in when the company's are not known (not read): those the note was written
 * in, read off its first lines ("RFL: …", in their order), then HyPlug's own it has not, to fill in. A
 * line that starts no section stays with the one before it, so callNote gives the note back as it was.
 */
export function sectionsOfNote(body: string, builtIn: readonly { key: string; label: string }[]): { key: string; label: string }[] {
  const lines = body.slice(HELD.exec(body)?.[0].length ?? 0).split("\n");
  const end = lines.indexOf("");
  const labels = [...new Set((end < 0 ? lines : lines.slice(0, end)).flatMap((l) => SECTION_LINE.exec(l)?.[1] ?? []))];
  const known = (label: string) => builtIn.find((b) => b.label === label);
  const written = labels.map((label) => known(label) ?? { key: `written:${label}`, label });
  return [...written, ...builtIn.filter((b) => !labels.includes(b.label))];
}

/** "Call on 8 Nov 2026 by Hafiz", without the blank line. */
export const heldText = (held: string) => held.trim();

/** The day of an edit, as notes say a day: "9 Dec", "24 Nov 2025" in another year. */
export function editedDay(iso: string, now = new Date()): string {
  const t = new Date(iso);
  const day = t.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return t.getFullYear() === now.getFullYear() ? day : `${day} ${String(t.getFullYear())}`;
}

/** "Edited 9 Dec by Aisyah" (their first name); null for a note never edited. */
export function editedLine(note: Pick<Note, "editedAt" | "editedBy">, now = new Date()): string | null {
  if (!note.editedAt || !note.editedBy) return null;
  return `Edited ${editedDay(note.editedAt, now)} by ${note.editedBy.name.split(" ")[0] ?? note.editedBy.name}`;
}

/** Said when someone else saved the note first (CONFLICT_STALE_VERSION). */
export const SOMEONE_ELSE_CHANGED = "Someone else changed this note while you were editing it. Reload to see their version, then make your change again.";

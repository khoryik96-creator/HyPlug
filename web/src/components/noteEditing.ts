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

/**
 * Whether this person may edit the note: its writer (Write notes), or anyone whose role may edit
 * anyone's (Edit notes, notes.any:update: owners and admins by default). Deleting is apart (mayDelete).
 */
export function mayEdit(note: Note, me: string | null, permissions: readonly Permission[]): boolean {
  if (NOT_EDITABLE.has(note.kind) || !permissions.includes("notes:create")) return false;
  return permissions.includes("notes.any:update") || (me !== null && note.authorId === me);
}

/**
 * Whether this person is offered Delete on a record's notes (1.127.0): a role that may delete anyone's
 * (Delete notes, notes.any:delete: owners and admins by default), which may also write notes (the server
 * asks for both). Apart from editing: an owner may let a role edit notes and delete none.
 */
export function mayDelete(permissions: readonly Permission[]): boolean {
  return permissions.includes("notes:create") && permissions.includes("notes.any:delete");
}

/** The Roles & access permission an edit or delete refused for lack of it needs, as the screen names it. */
const NOTE_PERMISSION: Partial<Record<Permission, string>> = {
  "notes:create": "Write notes", "notes.any:update": "Edit notes", "notes.any:delete": "Delete notes",
};

/**
 * What to say when the server refused to edit or delete a note for lack of a notes permission (403), naming
 * it as Roles & access does; null for anything else (that error is shown as it is).
 */
export function notAllowedText(error: unknown, doing: "edit" | "delete"): string | null {
  if (!(error instanceof ApiError) || error.code !== "FORBIDDEN") return null;
  const asked = error.details.permission;
  const name = typeof asked === "string" ? NOTE_PERMISSION[asked as Permission] : undefined;
  return name ? `Your role can't ${doing} this note. An admin can allow it in Settings › Roles & access (${name}).` : null;
}

/**
 * Why a call opens in HyPlug's own sections: the company's (Settings › Dropdowns) were not read, refused
 * for the role (no settings:read) or gone wrong. Nothing in the note is lost: what does not fit a section
 * stays in the one before it, or in the other notes.
 */
export function sectionsNotReadText(error: unknown): string {
  return error instanceof ApiError && error.code === "FORBIDDEN"
    ? "Your role can't see the company's call sections, so this call opens in HyPlug's own. Nothing in it is lost. An admin can allow it in Settings › Roles & access, under “Settings (dropdowns and fields)”."
    : "The company's call sections did not load, so this call opens in HyPlug's own. Nothing in it is lost.";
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

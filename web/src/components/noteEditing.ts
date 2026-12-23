// Editing a saved note (1.156.0), as plain rules: who may, which kinds, the
// sections a call was written in read back out of its note, and the
// "Edited 9 Dec by Aisyah" line. What was written, who is tagged and who
// joined change; its kind, date, writer and sensitive mark stay as logged,
// so the dashboard's counts never move.
import { ApiError, type Permission, type Schemas } from "../api/client";
import type { CallAnswers, CallList } from "./CallItems";
import { GONE } from "./goneSections";
import { notAllowed } from "./refused";

type Note = Schemas["Note"];

/** A whole call as recorded, and WhatsApp messages brought in, stay as they were kept. */
export const NOT_EDITABLE = new Set<Schemas["NoteKind"]>(["transcript", "whatsapp"]);

type Doing = "edit" | "delete";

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
  return missing === NEEDS[doing].own && would ? notAllowed(missing) : null;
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
 * A call's note read back into its sections, the reverse of callNote: "RFL: …" lines, up to the first
 * empty line, then the other notes. Each section's answer is its own wherever its line stands: the
 * company may have moved its sections since, or whoever wrote it not see its order (no settings:read).
 * A line that starts no section (one hidden or renamed since), or one already read, stays with the one
 * before it; a note not written in sections is all other notes. callNote(items, answers, other) gives
 * back the note as it was, its sections in the list's order.
 */
export function callPartsOf(body: string, items: readonly { key: string; label: string }[]): CallParts {
  const held = HELD.exec(body)?.[0] ?? "";
  const rest = body.slice(held.length);
  const lines = rest.split("\n");
  const answers: CallAnswers = {};
  let current: string | null = null;
  let i = 0;
  for (; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (line === "") break;
    const item = items.find((it) => answers[it.key] === undefined && line.startsWith(`${it.label}: `));
    if (item) {
      current = item.key;
      answers[current] = line.slice(item.label.length + 2);
    } else if (current !== null) {
      answers[current] = `${answers[current] ?? ""}\n${line}`;
    } else {
      break;
    }
  }
  if (current === null) return { held, answers: {}, other: rest };
  return { held, answers, other: lines.slice(i).join("\n").replace(/^\n+/, "") };
}

/**
 * A company's section as a call's note starts a line with it ("RFL: …"), when its name is not known: up
 * to 100 characters, as Settings takes, before the line's first ": ". Never a point in a list ("- Pay: …").
 */
const SECTION_LINE = /^(?![\s*•–-])((?:(?!: ).){1,100}): /u;

/** The section a line of a call's note starts: HyPlug's own by its name whatever it is, else a company's. */
function sectionOfLine(line: string, builtIn: readonly { label: string }[]): string | undefined {
  return builtIn.find((b) => line.startsWith(`${b.label}: `))?.label ?? SECTION_LINE.exec(line)?.[1];
}

/**
 * The sections to edit a call in when the company's are not known (not read): those the note was written
 * in, read off its first lines ("RFL: …") in their order, and HyPlug's own it has not, to fill in, each
 * just before the next of HyPlug's own it has: filled in, the note is as if written so at once, and no
 * line under the section before it moves. callNote gives the note back as it was.
 */
export function sectionsOfNote(body: string, builtIn: readonly { key: string; label: string }[]): { key: string; label: string }[] {
  const lines = body.slice(HELD.exec(body)?.[0].length ?? 0).split("\n");
  const end = lines.indexOf("");
  const labels = [...new Set((end < 0 ? lines : lines.slice(0, end)).flatMap((l) => sectionOfLine(l, builtIn) ?? []))];
  const sections = labels.map((label) => builtIn.find((b) => b.label === label) ?? { key: `written:${label}`, label });
  let at = sections.length; // from the last of HyPlug's own back: one the note has not goes before the one after it
  for (const own of [...builtIn].reverse()) {
    const has = sections.findIndex((s) => s.key === own.key);
    if (has < 0) sections.splice(at, 0, own);
    else at = has;
  }
  return sections;
}

/**
 * The company's sections to edit a call in, with one HyPlug no longer asks for that the note was written in
 * (goneSections.ts), where it stands in the note: its words keep their own box.
 */
export function withGoneSections(list: CallList, items: { key: string; label: string }[], body: string): { key: string; label: string }[] {
  const lines = body.split("\n");
  const at = (label: string) => lines.findIndex((l) => l.startsWith(`${label}: `));
  return (GONE[list] ?? []).reduce((all, gone) => {
    if (all.some((i) => i.label === gone.label)) return all;
    const own = { key: `gone:${gone.key}`, label: gone.label };
    const before = all.findLastIndex((i) => { const l = at(i.label); return l >= 0 && l < at(gone.label); });
    const next = [...all.slice(0, before + 1), own, ...all.slice(before + 1)];
    return callPartsOf(body, next).answers[own.key] === undefined ? all : next; // not written in it
  }, items);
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

// What was typed on a call page (a screening call, a reference check, an update
// call, an internal interview, a business development call, a client meeting)
// is kept in this browser tab until it is saved (1.145.0): a reload of the
// page, the "new version: Reload" banner, or the page opened again brings it
// back. In the tab's own storage only (gone when the tab closes), under the
// person signed in (another person signing in in this tab never sees it), and
// gone when they sign out. Storage refused (a private window, full): the page
// works as before, without it.
import type { Schemas } from "../api/client";
import { getToken, signedInAs } from "../auth";
import type { CallAnswers } from "./CallItems";
import { savedKey } from "./saveKey";
import type { CallWaits, KeptCall } from "./dictation/RecordCall";

const PREFIX = "hiringplug.callDraft:";
/** A draft written by another shape of the form is not read. */
const FORMAT = 1;

/** The line shown when a draft was brought back. */
export const RESTORED = "Restored what you typed before the page was reloaded.";

export type CallDraftData = Record<string, unknown>;

function tokenNow(): string | null {
  try {
    return getToken();
  } catch {
    return null;
  }
}

function who(): string | null {
  return signedInAs(tokenNow());
}

/** The sign-in whose drafts were cleared on signing out: none is written again
 *  under it while the sign-out goes on (a call still recording meanwhile). */
let signedOut: string | null = null;
/** The person whose drafts this tab keeps (setDraftsOwner). */
let owner: string | null = null;

/** Where the person signed in keeps their drafts (null: nobody signed in). */
function mineOf(): string | null {
  const person = who();
  return person ? `${PREFIX}${person}:` : null;
}

function keyOf(page: string, subjectId: string): string | null {
  const mine = mineOf();
  return mine ? `${mine}${page}:${subjectId}` : null;
}

/** Removes the drafts kept here whose key passes drop. */
function removeWhere(drop: (key: string) => boolean): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(PREFIX) && drop(key)) sessionStorage.removeItem(key);
    }
  } catch { /* storage refused: nothing kept to remove */ }
}

/** The draft kept for a call page and its record (null: none, nobody signed in, or not readable). */
export function readCallDraft(page: string, subjectId: string): CallDraftData | null {
  const key = keyOf(page, subjectId);
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return null;
    let draft: unknown = null;
    try { draft = JSON.parse(raw); } catch { /* corrupt: removed below */ }
    if (draft && typeof draft === "object" && !Array.isArray(draft) && (draft as CallDraftData).v === FORMAT) return draft as CallDraftData;
    sessionStorage.removeItem(key);
    return null;
  } catch {
    return null;
  }
}

/** Keeps a call page's draft (null: nothing in it, removed). Another person's drafts in this tab go. */
export function writeCallDraft(page: string, subjectId: string, draft: object | null): void {
  const mine = mineOf();
  if (!mine || (signedOut !== null && tokenNow() === signedOut)) return;
  const key = `${mine}${page}:${subjectId}`;
  try {
    if (draft === null) { sessionStorage.removeItem(key); return; }
    removeWhere((k) => !k.startsWith(mine));
    sessionStorage.setItem(key, JSON.stringify({ ...draft, v: FORMAT }));
  } catch { /* storage refused or full: not kept, the page works as before */ }
}

export function clearCallDraft(page: string, subjectId: string): void {
  const key = keyOf(page, subjectId);
  if (!key) return;
  try { sessionStorage.removeItem(key); } catch { /* storage refused */ }
}

/** Every call page's draft in this tab, on signing out: none is written again
 *  until someone signs in afresh (the sign-out ends on the server first). */
export function clearCallDrafts(): void {
  signedOut = tokenNow();
  removeWhere(() => true);
}

/** Someone signed in ("tenant:user"): another person's drafts left in this tab
 *  (their sign-in lapsed) go at once, not only when this one types on a call. */
export function setDraftsOwner(person: string): void {
  if (person === owner) return;
  owner = person;
  removeWhere((k) => !k.startsWith(`${PREFIX}${person}:`));
}

// What every call page keeps: its sections, other notes, the call notes not
// sorted yet, the sensitive tick and the recorded call (its words as text:
// the sound itself is never kept). How the call ended with Call back's day
// (1.195.0) is no longer brought back from a draft (1.204.1).
export interface CallParts {
  answers: CallAnswers;
  other: string;
  spoken: string;
  sensitive: boolean;
  call: KeptCall | null;
  waits: CallWaits | null;
  outcome?: Schemas["CallOutcome"] | null;
  remindOn?: string | null; // Call back's day (YYYY-MM-DD)
  saveKey?: string | undefined; // the call's name for every try at saving it (saveKey.ts)
}

const text = (v: unknown) => (typeof v === "string" ? v : "");
export const isDraftObject = (v: unknown): v is CallDraftData => typeof v === "object" && v !== null && !Array.isArray(v);

/** What the person's role may do on the form now (it may have changed since the draft was written). */
export interface CallMay {
  /** Keep a whole call (sensitive notes and salaries). */
  keep: boolean;
  /** Dictate and record: the call notes box is shown. */
  dictate: boolean;
  /** Mark the note sensitive: the tick is shown. */
  sensitive: boolean;
}

/** The parts of a call kept in a draft, as far as the role may use them now: no call notes
 *  where the box is not shown (a recorded call's words never saved unseen as a plain note),
 *  no sensitive tick it cannot see or untick. A call being recorded when the page went
 *  comes back as its words so far, to sort before saving; the rest of it can be recorded. */
export function callPartsOf(d: CallDraftData, may: CallMay): CallParts {
  const answers: CallAnswers = {};
  if (isDraftObject(d.answers)) for (const [k, v] of Object.entries(d.answers)) if (typeof v === "string") answers[k] = v;
  const w = d.waits;
  const waits = may.dictate && isDraftObject(w) && typeof w.seconds === "number" && text(w.words).trim() ? { seconds: w.seconds, words: text(w.words) } : null;
  const c = d.call;
  const call = isDraftObject(c) && typeof c.text === "string" && typeof c.seconds === "number"
    ? { text: c.text, seconds: c.seconds, keep: c.keep === true && may.keep, ...(typeof c.lost === "number" && c.lost > 0 ? { lost: c.lost } : {}),
      ...(text(c.unsorted).trim() ? { unsorted: text(c.unsorted) } : {}) } : null;
  // How the call ended (and Call back's day) in a draft written before 1.200.2 is not brought back: the forms no
  // longer show it, so it could be neither seen nor taken off, and would be saved with every call after.
  return { answers, other: text(d.other), spoken: may.dictate ? text(d.spoken) : "", sensitive: d.sensitive === true && may.sensitive, call, waits,
    outcome: null, remindOn: null, saveKey: savedKey(d.saveKey) };
}

/** Who else joined a client meeting or internal interview, as kept in a draft (1.155.0): user ids, at most ten. */
export function attendeesOf(d: CallDraftData): string[] {
  const a = d.attendees;
  if (!Array.isArray(a)) return [];
  return [...new Set(a.filter((v): v is string => typeof v === "string" && /^usr_[0-9a-z]{26}$/.test(v)))].slice(0, 10);
}

/** The answers to the sections shown now (keys: null while the company's sections load): one
 *  to a section hidden since is neither shown nor saved, so it is not kept either. */
export function shownAnswers(answers: CallAnswers, keys: string[] | null): CallAnswers {
  return keys ? Object.fromEntries(Object.entries(answers).filter(([k]) => keys.includes(k))) : answers;
}

/** Whether nothing was typed, spoken, recorded or tapped (how it ended). */
export function noCallParts(p: CallParts): boolean {
  return !p.other.trim() && !p.spoken.trim() && !p.call && !p.waits && !p.outcome && Object.values(p.answers).every((a) => !a.trim());
}


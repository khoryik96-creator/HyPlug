// An Outlook draft as the draft window's form holds it, and what saving it sends (only what changed).
import { api, type Schemas, unwrap } from "../../api/client";
import { wallTime } from "../calendar/dates";
import { plainToHtml, withoutCaretMarks } from "../clientEmail/richText";
import { FormInvalid } from "../forms";
import { keepHere, wholeAddresses } from "../keepOnClose";
import { outlookAddresses } from "./outlookAddresses";

type Draft = Schemas["OutlookDraft"];
type DraftInput = Schemas["OutlookDraftInput"];

export function inputOf(value: typeof emptyDraft, before?: Draft): DraftInput {
  const bodyHtml = withoutCaretMarks(value.html);
  if (!before) return { to: outlookAddresses(value.to), cc: outlookAddresses(value.cc), bcc: outlookAddresses(value.bcc), subject: value.subject, bodyHtml };
  return {
    ...(value.to !== before.to.join(", ") ? { to: outlookAddresses(value.to) } : {}),
    ...(value.cc !== before.cc.join(", ") ? { cc: outlookAddresses(value.cc) } : {}),
    ...(value.bcc !== before.bcc.join(", ") ? { bcc: outlookAddresses(value.bcc) } : {}),
    ...(value.subject !== before.subject ? { subject: value.subject } : {}),
    ...(value.html !== markupOf(before) && !before.bodyTruncated ? { bodyHtml } : {}),
  };
}

export const emptyDraft = { to: "", cc: "", bcc: "", subject: "", html: "" };
export const markupOf = (draft: Draft) => draft.bodyHtml ?? (draft.body ? plainToHtml(draft.body) : "");
export const formOf = (draft?: Draft) => draft ? {
  to: draft.to.join(", "), cc: draft.cc.join(", "), bcc: draft.bcc.join(", "), subject: draft.subject, html: markupOf(draft),
} : emptyDraft;

/** The time chosen for Send later, for the server; one that is over, or none, is said at its box. */
export function sendTime(at: string, zone: string): string {
  try {
    const date = wallTime(at, zone);
    if (date <= new Date()) throw new Error("Choose a future date and time.");
    return date.toISOString();
  } catch (error) {
    throw new FormInvalid({ sendAt: error instanceof Error ? error.message : "Choose a valid send time." });
  }
}

const whole = (value: string) => wholeAddresses(value).join(", ");

/**
 * Keeps what was written in Outlook's Drafts when its window is gone and nobody
 * is there to mend it: an address half typed stays out, and a draft Outlook does
 * not let change any more (changed there meanwhile) is kept as a new one. When
 * HyPlug or Outlook cannot be reached it is kept on this computer as it was
 * typed, under key: the next new message brings it back. Says if Outlook has it.
 */
export async function keepInDrafts(value: typeof emptyDraft, key: string, before?: Draft): Promise<boolean> {
  const kept = { ...value, to: whole(value.to), cc: whole(value.cc), bcc: whole(value.bcc) };
  try {
    if (before) {
      const changes = inputOf(kept, before);
      if (Object.keys(changes).length === 0) return true;
      const { data } = await api.PATCH("/v1/outlook/drafts/{messageId}", { params: { path: { messageId: before.messageId } }, body: { ...changes, version: before.version } });
      if (data || before.bodyTruncated) return true; // cut short here: Outlook alone has the whole message
    }
    unwrap(await api.POST("/v1/outlook/drafts", { body: inputOf(kept) }));
    return true;
  } catch {
    if (!before?.bodyTruncated) keepHere(key, value);
    return false;
  }
}

const beingKept = new Map<string, Promise<unknown>>();

/** A draft whose window is gone, still being kept: until then, opening it again waits (keptFirst). */
export function whileKept(id: string, kept: Promise<unknown>) {
  const over = kept.catch(() => undefined).then(() => { if (beingKept.get(id) === over) beingKept.delete(id); });
  beingKept.set(id, over);
}

/** Before a draft is read: its last words are in it, and the version they left. */
export async function keptFirst(id: string) {
  await Promise.resolve(); // a window the same click closed says first that it is keeping it (useWhenGone)
  await beingKept.get(id);
}

// An Outlook draft as the draft window's form holds it, and what saving it sends (only what changed).
import type { Schemas } from "../../api/client";
import { plainToHtml, withoutCaretMarks } from "../clientEmail/richText";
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

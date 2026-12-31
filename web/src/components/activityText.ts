// Turns an audit entry into a sentence: "changed Current title from
// Accountant to Senior Accountant". Salary changes never carry amounts.
import type { ActivityEntry } from "../api/client";
import { CALL_OUTCOME, formatDay, NOTE_KIND } from "../labels";

/** "currentTitle" -> "current title"; a few fields get friendlier names. */
export function fieldName(field: string): string {
  const named: Record<string, string> = {
    workAuthorization: "work authorization", noticePeriod: "notice period", linkedinUrl: "LinkedIn",
    registrationNumber: "registration no.", companyId: "company", contactId: "hiring contact", workType: "work type",
    workArrangement: "where", reasonNote: "note", altEmail: "alternate email", altPhone: "alternate phone", ownerId: "owner",
  };
  return named[field] ?? field.replace(/([A-Z])/g, " $1").toLowerCase();
}

/** A changed value in words: "—" for nothing, a notice period as "1 month". */
export function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.length > 0 ? value.map(show).join(", ") : "—";
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if ("value" in v && "unit" in v) return `${String(v.value)} ${String(v.unit)}`;
    if ("status" in v) return String(v.status).replace("_", " ");
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

/** Who did it: the client, for what they did on a shortlist link (the app records it for them). */
export function actorOf(entry: ActivityEntry): string {
  const byClient = ["client_shortlist.opened", "client_shortlist.answered", "client_shortlist.answer_changed"].includes(entry.action);
  return byClient && entry.actorName === "System" ? "The client" : entry.actorName;
}

/** The one duplicate check's ways in and reasons (candidate.joined), in words. */
const JOINED_VIA: Record<string, string> = { cv_import: "a CV import", careers: "an application", spreadsheet: "a spreadsheet row", add_candidate: "Add candidate", jobadder: "their JobAdder record" };
const JOINED_BY: Record<string, string> = { email: "email", linkedin: "LinkedIn profile", phone: "phone and name" };

type Entry = Pick<ActivityEntry, "action" | "changes">;

/** What happened, in words; null for entries the timeline shows another way (notes). */
export function describe(entry: Entry): string | null {
  const own = ownWords(entry);
  if (own !== undefined) return own;
  // Entries are written by many modules over time: any shape must read, never break the page.
  const changes = changesOf(entry).map(([field, change]) => {
    // The owner is kept by user id (*.owner_changed, and merges): an id means nothing to a reader.
    if (field === "ownerId") return "changed the owner";
    if (change === null || typeof change !== "object" || Array.isArray(change)) return `${fieldName(field)}: ${show(change)}`;
    const c = change as { from?: unknown; to?: unknown; redacted?: boolean };
    if (c.redacted) return `changed ${fieldName(field)}`;
    if (!("from" in c) && !("to" in c)) return `changed ${fieldName(field)}`;
    return `changed ${fieldName(field)} from ${show(c.from)} to ${show(c.to)}`;
  });
  return changes.length > 0 ? `${changes.join("; ")}${byCv(entry)}` : plainly(entry);
}

/** The same where there is little room (beside a CV): which details changed, not from what to what. */
export function briefly(entry: Entry): string | null {
  const own = ownWords(entry);
  if (own !== undefined) return own;
  if (entry.action === "company.terms_saved") return "changed the terms";
  const named = changesOf(entry).flatMap(([field, change]) => (change !== null && typeof change === "object" && !Array.isArray(change) ? [field === "ownerId" ? "owner" : fieldName(field)] : []));
  if (named.length === 0) return describe(entry);
  const last = named.pop() ?? "";
  return `changed ${named.length > 0 ? `${named.join(", ")} and ${last}` : last}${byCv(entry)}`;
}

/** The details changed. Which document they were read from is only an id, which means nothing to a reader. */
const changesOf = (entry: Entry) => Object.entries(entry.changes).filter(([field]) => field !== "documentId");
const byCv = (entry: Entry) => (entry.action === "candidate.updated_from_cv" ? ", read from their CV" : "");
const plainly = ({ action }: Entry) => action.split(".")[1] ?? action;

/** What the mail server said of a contact's address (contact.mailbox_checked). */
const MAILBOX: Record<string, string> = {
  accepted: "it works", catch_all: "it may work", invalid: "emails to it bounce", unknown: "the mail server did not say",
};
/** Said the same whatever the entry holds: a count or an id, which mean nothing to a reader. */
const ALWAYS: Record<string, string> = {
  "contact.mailbox_check_started": "asked whether their email address works",
  "contact.mailbox_bounced": "found their email address does not work: an email to it came back",
  "contact.linkedin_checked": "checked on LinkedIn whether they still work there",
  "contact.linkedin_checks_started": "checked its contacts on LinkedIn",
  "contact.mailbox_checks_started": "asked whether its contacts' email addresses work",
  "company.hr_scan_started": "looked for its HR people on LinkedIn",
  "company.hr_scan_page": "read more of its people on LinkedIn",
  "company.hr_scan_joined": "read on LinkedIn since when one of its people works there",
  "company.autofill_requested": "asked the AI to read its website",
  "company.autofilled": "read its website for its details",
};

/** The entries with words of their own; undefined for the others. */
function ownWords(entry: Entry): string | null | undefined {
  const [, verb] = entry.action.split(".");
  const always = ALWAYS[entry.action];
  if (always) return always;
  if (verb === "industries_saved") return "changed the industries";
  switch (entry.action) {
    case "candidate.screened": {
      const on = typeof entry.changes.calledOn === "string" ? ` on ${formatDay(entry.changes.calledOn)}` : "";
      if (entry.changes.salary === true) return `logged a screening call${on} and updated the salary`;
      if (entry.changes.salarySentButOlder === true) return `logged a screening call${on} (its salary was kept with the call; a later call's salary stays current)`;
      return `logged a screening call${on}`;
    }
    case "candidate.update_call_recorded": { // 1.257.0: what of the profile it changed, never the values
      const on = typeof entry.changes.calledOn === "string" ? ` on ${formatDay(entry.changes.calledOn)}` : "";
      const parts = [entry.changes.noticePeriod === true ? "notice period" : "", entry.changes.salary === true ? "salary" : ""].filter(Boolean);
      return `logged an update call${on}${parts.length > 0 ? ` and updated the ${parts.join(" and ")}` : ""}`
        + (entry.changes.salarySentButOlder === true ? " (its salary was kept with the call; a later call's salary stays current)" : "");
    }
    case "candidate.compensation_updated":
      return "changed the salary details";
    case "job.salary_updated":
      return "changed the salary budget";
    case "note.created":
    case "note.reply_created": // read under its note
      return null;
    case "note.deleted":
      return "deleted a note";
    case "note.reply_updated":
      return "edited a reply to a note";
    case "note.reply_deleted":
      return "deleted a reply to a note";
    case "note.updated": {
      // An edit in place (1.156.0): which parts, never the words; its date and kind stay, so the counts do too.
      const kind = typeof entry.changes.kind === "string" ? (NOTE_KIND as Record<string, string>)[entry.changes.kind] : undefined;
      const what = !kind || kind === "Note" ? "a note" : `${/^[AEIOU]/.test(kind) ? "an" : "a"} ${kind.toLowerCase()}`;
      // A day picked with /date while editing (1.184.1): the days, which are no words of the note.
      const days = Array.isArray(entry.changes.reminders) ? entry.changes.reminders.filter((d): d is string => typeof d === "string") : [];
      const reminders = days.length > 0 ? `${days.length === 1 ? "a reminder" : "reminders"} on ${days.map(formatDay).join(", ")}` : "reminders";
      // How the call ended (1.195.0): from what to what, the outcome only.
      const out = (v: unknown) => (typeof v === "string" ? (CALL_OUTCOME as Record<string, string>)[v] ?? v : "none");
      const change = entry.changes.outcome as { from?: unknown; to?: unknown } | undefined;
      const outcome = change ? `how it ended: ${out(change.from)} to ${out(change.to)}` : "how it ended";
      const jobBrief = (entry.changes.jobBrief as { to?: unknown } | undefined)?.to === true ? "tagged Job brief" : "the tag Job brief taken off"; // 1.308.0
      const named: Record<string, string> = { body: "what was written", mentions: "who is tagged", attendees: "who joined", reminders, outcome, jobBrief };
      const parts = Array.isArray(entry.changes.changed) ? entry.changes.changed.flatMap((c) => (typeof c === "string" && named[c] ? [named[c]] : [])) : [];
      if (parts.length === 1 && parts[0] === jobBrief) return jobBrief === "tagged Job brief" ? `tagged ${what} Job brief` : `took the tag Job brief off ${what}`;
      return `edited ${what}${parts.length > 0 ? ` (${parts.join(", ")})` : ""}`;
    }
    case "note.attendees_changed": {
      // Who joined a meeting or interview (1.155.0): by id only, so how many.
      const n = (v: unknown) => (Array.isArray(v) ? v.length : 0);
      const what = entry.changes.kind === "internal_interview" ? "an internal interview" : "a client meeting";
      const parts = [n(entry.changes.added) > 0 ? `added ${String(n(entry.changes.added))}` : "", n(entry.changes.removed) > 0 ? `took off ${String(n(entry.changes.removed))}` : ""];
      const said = parts.filter(Boolean).join(", ");
      return said ? `changed who joined ${what} (${said})` : `changed the order of who joined ${what}`;
    }
    case "candidate.screening_call_removed":
      return "removed a screening call (its note was deleted): it no longer counts as a call";
    case "candidate.update_call_removed":
      return "removed an update call (its note was deleted): it no longer counts as a call";
    case "candidate.merged":
    case "contact.merged":
    case "company.merged": {
      const filled = Array.isArray(entry.changes.filled) ? (entry.changes.filled as unknown[]).map((f) => fieldName(String(f))) : [];
      const who = typeof entry.changes.duplicateName === "string" && entry.changes.duplicateName ? ` (${entry.changes.duplicateName})` : "";
      return `merged in a duplicate record${who}${filled.length > 0 ? `, taking ${filled.join(", ")} from it` : ""}`;
    }
    case "candidate.merged_into":
    case "contact.merged_into":
    case "company.merged_into":
      return "merged this record into another one";
    // Only the first read and a different number are noted, never the same one read again (1.254.9).
    case "company.linkedin_number_kept": {
      const n = entry.changes.linkedinCompanyId as { from?: unknown; to?: unknown } | undefined;
      const page = typeof entry.changes.page === "string" ? ` from ${entry.changes.page}` : "";
      return n?.from ? `changed LinkedIn's number for the company from ${show(n.from)} to ${show(n.to)}, read again${page}`
        : `kept LinkedIn's number for the company, ${show(n?.to)}, read${page}`;
    }
    // Undoing a merge, within its 30 days (1.192.0): ids only, so no names.
    case "candidate.merge_undone":
      return "undid a merge: the duplicate merged in is back, with their own CVs, notes and jobs";
    case "candidate.unmerged":
      return "undid this record's merge into another one: it is back";
    case "candidate.merge_purged":
      return "deleted this merged duplicate for good: its 30 days to undo the merge were over";
    case "candidate.not_duplicate":
      return "said this is not the same person as a possible duplicate";
    case "candidate.word_renamed": {
      const what = { it_skill: "the IT skill", certification: "the certification", specialization: "the specialization" }[String(entry.changes.list)] ?? "a word";
      return `renamed ${what} ${show(entry.changes.from)} to ${show(entry.changes.to)} (in Settings, for every candidate who had it)`;
    }
    case "candidate.filled_from_cv": {
      const fields = Object.keys(entry.changes).map(fieldName);
      return fields.length > 0 ? `filled in from their CV: ${fields.join(", ")}` : "read their CV";
    }
    case "email.shortlist_sent": {
      const n = typeof entry.changes.candidates === "number" ? entry.changes.candidates : 0;
      return `emailed the client about ${String(n)} candidate${n === 1 ? "" : "s"}`;
    }
    case "client_shortlist.created": {
      const n = typeof entry.changes.candidates === "number" ? entry.changes.candidates : 0;
      const to = typeof entry.changes.emailedTo === "string" ? ` and emailed it to ${entry.changes.emailedTo}` : "";
      return `made a client link for ${String(n)} candidate${n === 1 ? "" : "s"}${to}`;
    }
    case "client_shortlist.shared":
      return `put them on a client link for ${show(entry.changes.jobTitle)}${entry.changes.blind === true ? " (blind CV)" : ""}`;
    case "client_shortlist.opened":
      return "opened the shortlist link";
    case "client_shortlist.revoked":
      return "revoked a client link";
    case "client_shortlist.answered": {
      const verb = entry.changes.decision === "approved" ? "approved" : entry.changes.decision === "question" ? "asked about" : "rejected";
      const who = typeof entry.changes.candidateName === "string" ? entry.changes.candidateName : `them for ${show(entry.changes.jobTitle)}`;
      const said = typeof entry.changes.comment === "string" ? `: “${entry.changes.comment}”` : "";
      return `${verb} ${who} on the shortlist link${said}`;
    }
    case "client_shortlist.answer_changed": {
      const was = { approved: "approval of", rejected: "rejection of", question: "question about" }[String(entry.changes.decision)] ?? "answer on";
      const who = typeof entry.changes.candidateName === "string" ? entry.changes.candidateName : `them for ${show(entry.changes.jobTitle)}`;
      return `took back their ${was} ${who} on the shortlist link (Change my answer)`;
    }
    case "job.stages_changed":
      return entry.changes.via === "JobAdder import" ? "gave this job JobAdder's stages, as its people from JobAdder were put on it" : "changed this job's stages";
    case "job.brief_chosen": // 1.308.0: which call, by its id only
      return "chose a call with the client as this job's brief";
    case "job.brief_removed":
      return "took a call with the client off this job's brief";
    case "job.jd_uploaded":
      return `uploaded the job description ${show(entry.changes.fileName)}`;
    case "job.jd_deleted":
      return `deleted the job description ${show(entry.changes.fileName)}`;
    case "job.jd_kept":
      return "kept the job description the job was added from";
    case "consent.kept_withdrawn":
      return "applied through the careers page; their consent stays withdrawn until someone confirms it with them";
    case "candidate.joined": { // the one duplicate check (1.192.0)
      const filled = Array.isArray(entry.changes.filled) ? (entry.changes.filled as unknown[]).map((f) => fieldName(String(f))) : [];
      const via = JOINED_VIA[String(entry.changes.via)] ?? "someone coming in";
      return `added ${via} to this candidate (the same ${JOINED_BY[String(entry.changes.by)] ?? "details"})${filled.length > 0 ? `, filling in ${filled.join(", ")}` : ""}`;
    }
    case "candidate.created": // brought in from the JobAdder archive (1.196.0), else as any record
      return entry.changes.via === "jobadder" ? "brought this candidate into HyPlug from their JobAdder record" : "added this record";
    case "candidate.duplicate_flagged":
      return `put this candidate on the list of possible duplicates to review: another candidate has ${
        entry.changes.reason === "same_email" ? "the email JobAdder has for them" : "the same phone number"} and another name`;
    case "candidate.contact_filled": {
      const filled = Array.isArray(entry.changes.filled) ? (entry.changes.filled as unknown[]).map((f) => fieldName(String(f))) : [];
      return `filled in the empty ${filled.join(" and ") || "details"} from who sent the CV (a WhatsApp chat or an email)`;
    }
    case "contact.mailbox_checked":
      return `checked their email address: ${MAILBOX[String(entry.changes.status)] ?? "no answer yet"}`;
    case "company.industry_picked":
      return `chose its industry with AI: ${show(entry.changes.industry)}`;
    case "company.document_added":
    case "contact.file_added": // 1.304.0
    case "job.file_added":
      return `added the file ${show(entry.changes.fileName)}`;
    case "company.document_deleted":
    case "contact.file_deleted":
    case "job.file_deleted":
      return `deleted the file ${show(entry.changes.fileName)}`;
    case "jobadder.contact_files": // the import (1.304.0)
    case "jobadder.job_files": {
      const n = Array.isArray(entry.changes.attachments) ? entry.changes.attachments.length : 0;
      return `brought ${n === 1 ? "a file" : `${String(n)} files`} over from JobAdder`;
    }
    case "contact.employment_check_started":
      return `checked their LinkedIn profile (${show(entry.changes.fileName)})`;
    case "contact.employment_checked":
      return entry.changes.status !== "read"
        ? "could not read their LinkedIn profile"
        : `read their LinkedIn profile${"linkedinUrl" in entry.changes ? " and added their LinkedIn address" : ""}`;
  }
  return verb === "created" ? "added this record" : undefined;
}

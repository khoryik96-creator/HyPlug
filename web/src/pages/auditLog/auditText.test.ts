import { describe, expect, it } from "vitest";

import { changeLines, exportedList, recordHref, whatHappened } from "./auditText";
import { changesQuery, defaultFilters, readView, salaryQuery, viewHash } from "./filters";
import { dayText } from "./when";

const said = (action: string, changes: Record<string, unknown> = {}) => whatHappened({ action, changes });

describe("audit log sentences", () => {
  it("has its own words for the common entries", () => {
    expect(said("user.signed_in")).toBe("Signed in");
    expect(said("user.sign_in_failed")).toBe("Someone failed to sign in: wrong password");
    expect(said("user.two_step_failed")).toBe("Someone failed to sign in: wrong two-step code");
    expect(said("application.moved", { stage: { from: "applied", to: "interview" } })).toBe("Moved to Interview");
    expect(said("application.forecast_typed", { forecast: { changed: true, redacted: true }, stage: "offer" })).toBe("Typed over a candidate's forecast");
    expect(said("application.forecast_reset")).toBe("Set a candidate's forecast back to the worked-out one");
    expect(said("job.brief_chosen", { noteId: "note_1" })).toBe("Chose a call with the client as this job's brief");
    expect(said("job.brief_removed", { noteId: "note_1" })).toBe("Took a call with the client off this job's brief");
    expect(said("candidate.exported", { count: 212, salaries: true })).toBe("Exported candidates (212)");
    expect(said("company.exported", { count: 3 })).toBe("Exported companies (3)");
    expect(said("candidate.compensation_updated", { compensation: { changed: true, redacted: true } })).toBe("Changed the salary details");
    expect(said("email.queued", { salary: true })).toBe("Sent an email with salary");
    expect(said("candidate.word_renamed", { list: "certification", from: "CISCO", to: "Cisco CCNA" }))
      .toBe("Renamed the certification CISCO to Cisco CCNA (in Settings, for every candidate who had it)");
    expect(said("candidate.cv_value_kept", { field: "currentTitle", documentId: "doc_1" })).toBe("Kept a candidate's value over what their CV says");
    expect(said("candidate.cv_value_used")).toBe("Used what a candidate's CV says in place of a value set by hand");
    expect(said("document.reading_corrected", { candidateId: "can_1", fields: ["phone"] })).toBe("Corrected what was read from a CV");
    expect(said("document.reading_feedback", { unticked: ["email"], reader: "rules@16" })).toBe("Told what was read wrong from a CV");
    expect(said("document.recheck_queued", { cvs: 2, batch: "B1", by: "hp cv-recheck" })).toBe("Asked for the corrected CVs to be read again (hp cv-recheck)");
    expect(said("document.learning_queued", { cvs: 40, run: "R1" })).toBe("Sent the corrected CVs for the CV reader to learn from");
    expect(said("document.cv_reader_learned", { active: true, examples: 284, corrections: 262 }))
      .toBe("The CV reader learned from corrections, and reads CVs with it");
    expect(said("document.cv_reader_learned", { active: false })).toBe("The CV reader learned from corrections (not used yet)");
    expect(said("today.marked", { mark: "done" })).toBe("Marked a row of the Today list done");
    expect(said("today.marked", { mark: "later", until: "2026-12-14T00:00:00Z" })).toBe("Put off a row of the Today list");
    expect(said("today.marked", { mark: "stop" })).toBe("Stopped a chaser on the Today list");
    expect(said("today.marked", { mark: "not_a_fit" })).toBe("Marked a row of the Today list not a fit");
    expect(said("today.marked", { mark: "sent" })).toBe("Marked a lead's follow-up on the Today list sent");
    expect(said("today.unmarked", { mark: "done" })).toBe("Undid a mark on the Today list");
  });

  it("words an update call with what of the profile it changed, never the values (1.257.0)", () => {
    expect(said("candidate.update_call_recorded", { calledOn: "2026-12-23", noticePeriod: true, salary: true, salarySentButOlder: false }))
      .toBe("Logged an update call on 23 Dec 2026 and updated the notice period and salary");
    expect(said("candidate.update_call_removed", { callId: "scl_1" })).toBe("Removed an update call (its note was deleted): it no longer counts as a call");
  });

  it("words a reply to a note without its words (1.305.0)", () => {
    const reply = { noteId: "note_1", replyId: "nrep_1", kind: "general" };
    expect(whatHappened({ action: "note.reply_created", changes: { ...reply, mentions: ["usr_1"] } })).toBe("Replied to a note");
    expect(whatHappened({ action: "note.reply_updated", changes: { ...reply, changed: ["body"] } })).toBe("Edited a reply to a note");
    expect(whatHappened({ action: "note.reply_deleted", changes: reply })).toBe("Deleted a reply to a note");
  });

  it("words a full call's summary without its words (1.203.0)", () => {
    expect(said("note.summary_asked", { run: 1, kind: "transcript" })).toBe("Asked the AI to summarise a full call");
    expect(said("note.summarized", { run: 1, ok: true, headings: 3 })).toBe("The AI summarised a full call");
    expect(said("note.summarized", { run: 2, ok: false, headings: 0 })).toBe("The AI could not summarise a full call");
  });

  it("words LinkedIn's early warning, with counts only (1.207.0)", () => {
    expect(said("companion_sample.kept", { elements: 24, places: 3, cut: false })).toBe("Kept a LinkedIn page sample from a failed companion read");
    expect(said("companion_fix.asked", { read: "people_search", places: 3 })).toBe("Asked the AI to suggest a fix for a LinkedIn page that changed");
    expect(said("companion_fix.suggested", { status: "ready", places: 1 })).toBe("The AI suggested a fix for a LinkedIn page that changed");
    expect(said("companion_fix.suggested", { status: "no_fix", places: 0 })).toBe("The AI found no safe fix for a LinkedIn page that changed");
    expect(said("companion_fix.suggested", { status: "failed", places: 0 })).toBe("The AI could not suggest a fix for a LinkedIn page that changed");
    expect(said("companion_fix.applied", { places: ["hr.card"], found: [10] })).toBe("Applied a fix for a LinkedIn page that changed");
    expect(said("companion_fix.dismissed", { places: 1 })).toBe("Dismissed a fix for a LinkedIn page that changed");
    expect(said("companion_fix.undone", { places: 1 })).toBe("Undid a fix for a LinkedIn page that changed");
  });

  it("words the one duplicate check's entries (1.192.0)", () => {
    expect(said("candidate.joined", { by: "phone", via: "careers" })).toBe("Added an application to this candidate (the same phone and name)");
    expect(said("candidate.duplicate_flagged", { otherId: "cand_1", reason: "same_phone", via: "cv_import" }))
      .toBe("Put this candidate on the list of possible duplicates to review: another candidate has the same phone number and another name");
    expect(said("jobadder.deleted_for_good", { candidateId: "cand_1" })).toBe("Emptied the JobAdder record of a candidate deleted for good");
    expect(said("candidate.contact_filled", { filled: ["phone", "email"], from: "sender" }))
      .toBe("Filled in the empty phone and email from who sent the CV (a WhatsApp chat or an email)");
  });

  it("builds a sentence from any other action, and never breaks", () => {
    expect(said("candidate.updated")).toBe("Changed a candidate");
    expect(said("job.created")).toBe("Added a job");
    expect(said("interview.scheduled")).toBe("Scheduled an interview");
    expect(said("email_template.created")).toBe("Added an email template");
    expect(said("user.invited")).toBe("Invited a team member");
    expect(said("candidate.industries_saved")).toBe("Saved a candidate's industries");
    expect(said("notification.settings_changed")).toBe("Changed the notification settings");
    expect(said("settings.salary_calculation_changed")).toBe("Changed the salary calculation settings");
    expect(said("settings.backup_downloaded")).toBe("Downloaded a backup");
    expect(said("invoice_settings.saved")).toBe("Saved the invoice settings");
    expect(said("ai_usage.warning_reached")).toBe("AI usage: warning reached");
    expect(said("odd")).toBe("Odd: odd");
  });

  it("shows what changed, from -> to, and a hidden salary only as changed", () => {
    expect(changeLines({
      noticePeriod: { from: { value: 1, unit: "month" }, to: { value: 2, unit: "month" } },
      compensation: { changed: true, redacted: true },
      subject: { changed: true, redacted: true },
      stage: { from: "applied", to: "interview" },
      salaries: true, count: 89,
    })).toEqual([
      { field: "Notice period", kind: "change", from: "1 month", to: "2 months" },
      { field: "Compensation", kind: "hidden", amount: true },
      { field: "Subject", kind: "hidden", amount: false },
      { field: "Stage", kind: "change", from: "Applied", to: "Interview" },
      { field: "Salaries", kind: "detail", value: "yes" },
      { field: "Count", kind: "detail", value: "89" },
    ]);
    expect(changeLines({ forecast: { changed: true, redacted: true } })).toEqual([{ field: "Forecast", kind: "hidden", amount: true }]);
  });

  it("links candidates, jobs, companies and contacts to their pages", () => {
    expect(recordHref({ entityType: "candidate", entityId: "cand_01abc", candidateId: null })).toBe("#/candidates/cand_01abc");
    expect(recordHref({ entityType: "job_order", entityId: "jo_01abc", candidateId: null })).toBe("#/jobs/jo_01abc");
    expect(recordHref({ entityType: "email", entityId: "em_01abc", candidateId: null })).toBeNull();
    expect(recordHref({ entityType: "application", entityId: "appl_01abc", candidateId: "cand_01abc" }), "a candidate on a job").toBe("#/candidates/cand_01abc");
    expect(recordHref({ entityType: "application", entityId: "appl_01abc", candidateId: null })).toBeNull();
    expect(exportedList("candidate.exported")).toBe("Candidate list");
    expect(exportedList("candidate.updated")).toBeNull();
    expect(exportedList("auditlog.exported")).toBe("Audit log list");
  });
});

describe("audit log filters", () => {
  const now = new Date(2026, 10, 24, 15, 0);

  it("defaults to the last 30 days and keeps the view in the address", () => {
    expect(defaultFilters(now)).toEqual({ who: "", what: "", from: "2026-10-26", to: "2026-11-24" });
    const view = readView("#/settings/audit-log?tab=salary&who=usr_1&what=export&from=2026-11-01&to=", true, now);
    expect(view).toEqual({ tab: "salary", filters: { who: "usr_1", what: "export", from: "2026-11-01", to: "" } });
    expect(readView(viewHash(view.tab, view.filters), true, now)).toEqual(view);
    expect(readView("#/settings/audit-log?tab=salary&what=export", false, now).tab).toBe("changes");
    expect(readView("#/settings/audit-log?tab=salary&who=system", true, now).filters.who).toBe("");
    expect(readView("#/settings/audit-log?who=system", true, now).filters.who).toBe("system");
    expect(readView("#/settings/audit-log?what=export&from=nonsense", true, now).filters).toEqual({ ...defaultFilters(now), what: "" });
  });

  it("turns What into the action the API finds", () => {
    const later = new Date(2026, 11, 2, 9, 0);
    const f = { who: "system", what: "sign-ins", from: "2026-11-01", to: "2026-11-24" };
    expect(changesQuery(f, later)).toEqual({ actor: "system", action: "user.signed_in,user.sign_in_failed,user.two_step_failed", from: "2026-11-01", to: "2026-11-24" });
    expect(changesQuery({ ...f, who: "", what: "pipeline", from: "" }, later)).toEqual({ action: "application", to: "2026-11-24" });
    // Some kinds are written under several actions: formatted CVs, and each settings page's own.
    expect(changesQuery({ ...f, who: "", what: "documents" }, later).action?.split(",")).toEqual(expect.arrayContaining(["document", "cv"]));
    expect(changesQuery({ ...f, who: "", what: "settings" }, later).action?.split(",")).toEqual(
      expect.arrayContaining(["settings", "invoice_settings", "tenant.renamed", "reports.settings_saved", "agency.two_step_required"]));
    expect(salaryQuery({ ...f, who: "usr_1", what: "candidate_list" }, later)).toEqual({ user: "usr_1", kind: "candidate_list", from: "2026-11-01", to: "2026-11-24" });
  });

  it("sends no end when To is today (the API's days are the agency's, which may still be on)", () => {
    const today = new Date(2026, 10, 24, 23, 30);
    const f = { who: "", what: "", from: "2026-11-01", to: "2026-11-24" };
    expect(changesQuery(f, today)).toEqual({ from: "2026-11-01" });
    expect(salaryQuery(f, today)).toEqual({ from: "2026-11-01" });
    expect(changesQuery({ ...f, to: "2026-11-23" }, today)).toEqual({ from: "2026-11-01", to: "2026-11-23" });
  });

  it("writes days as today, yesterday, or the date", () => {
    expect(dayText("2026-11-24", now)).toBe("Today");
    expect(dayText("2026-11-23", now)).toBe("Yesterday");
    expect(dayText("2026-11-20", now)).toBe("Fri 20 Nov");
    expect(dayText("2025-12-31", now)).toBe("31 Dec 2025");
  });
});

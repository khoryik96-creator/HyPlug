import { describe as group, expect, it } from "vitest";

import { actorOf, briefly, describe } from "./activityText";

const entry = (action: string, changes: Record<string, unknown>) =>
  (({ id: "aud_1", action, at: "2026-11-12T04:00:00Z", actorName: "Aina", changes }));

group("logged screening calls in the timeline", () => {
  it("reads as a sentence, not the raw record", () => {
    expect(describe(entry("candidate.screened", { calledBy: "usr_01m76w5z", calledOn: "2026-11-12", note: true, salary: true, salarySentButOlder: false })))
      .toBe("logged a screening call on 12 Nov 2026 and updated the salary");
    expect(describe(entry("candidate.screened", { calledOn: "2026-11-05", note: true, salary: false, salarySentButOlder: true })))
      .toBe("logged a screening call on 5 Nov 2026 (its salary was kept with the call; a later call's salary stays current)");
    expect(describe(entry("candidate.screened", { calledOn: "2026-11-05", note: true, salary: false, salarySentButOlder: false })))
      .toBe("logged a screening call on 5 Nov 2026");
  });
});

group("logged update calls in the timeline", () => {
  const recorded = (changes: Record<string, unknown>) => describe(entry("candidate.update_call_recorded", { calledOn: "2026-12-23", note: true, noticePeriod: false, salary: false, salarySentButOlder: false, ...changes }));
  it("says what of the profile the call changed, never the values", () => {
    expect(recorded({ noticePeriod: true, salary: true })).toBe("logged an update call on 23 Dec 2026 and updated the notice period and salary");
    expect(recorded({ salary: true })).toBe("logged an update call on 23 Dec 2026 and updated the salary");
    expect(recorded({ noticePeriod: true, salarySentButOlder: true }))
      .toBe("logged an update call on 23 Dec 2026 and updated the notice period (its salary was kept with the call; a later call's salary stays current)");
    expect(recorded({})).toBe("logged an update call on 23 Dec 2026");
    expect(describe(entry("candidate.update_call_removed", { callId: "scl_1", noteId: "note_1" }))).toBe("removed an update call (its note was deleted): it no longer counts as a call");
  });
});

group("client shortlist links in the timeline", () => {
  it("says what the recruiter and the client did", () => {
    expect(describe(entry("client_shortlist.created", { candidates: 2, emailedTo: "aisyah@maju.test" })))
      .toBe("made a client link for 2 candidates and emailed it to aisyah@maju.test");
    expect(describe(entry("client_shortlist.shared", { jobTitle: "Finance Manager", blind: true }))).toBe("put them on a client link for Finance Manager (blind CV)");
    expect(describe(entry("client_shortlist.answered", { decision: "approved", candidateName: "Siti Tan", comment: "Let's meet." })))
      .toBe("approved Siti Tan on the shortlist link: “Let's meet.”");
    expect(describe(entry("client_shortlist.answered", { decision: "rejected", jobTitle: "Finance Manager", comment: null })))
      .toBe("rejected them for Finance Manager on the shortlist link");
    expect(describe(entry("client_shortlist.revoked", {}))).toBe("revoked a client link");
    expect(describe(entry("client_shortlist.answered", { decision: "question", candidateName: "Siti Tan", comment: "Can she start in March?" })))
      .toBe("asked about Siti Tan on the shortlist link: “Can she start in March?”");
    expect(describe(entry("client_shortlist.answer_changed", { decision: "approved", candidateName: "Siti Tan" })))
      .toBe("took back their approval of Siti Tan on the shortlist link (Change my answer)");
  });

  it("names the client as who opened and answered", () => {
    expect(actorOf({ ...entry("client_shortlist.opened", {}), actorName: "System" })).toBe("The client");
    expect(actorOf({ ...entry("client_shortlist.answer_changed", {}), actorName: "System" })).toBe("The client");
    expect(actorOf({ ...entry("client_shortlist.created", {}), actorName: "Aina" })).toBe("Aina");
  });
});

group("a word renamed in Settings", () => {
  it("says which word became which, on the candidate's timeline", () => {
    expect(describe(entry("candidate.word_renamed", { list: "it_skill", from: "Golang", to: "Go" })))
      .toBe("renamed the IT skill Golang to Go (in Settings, for every candidate who had it)");
  });
});

group("owners in the timeline", () => {
  it("says the owner changed, never a user id", () => {
    for (const action of ["contact.owner_changed", "company.owner_changed", "candidate.owner_changed", "job.owner_changed"]) {
      expect(describe(entry(action, { ownerId: { from: null, to: "usr_01jbz6w0m0k8q9x2r3s4t5v6w7" } }))).toBe("changed the owner");
    }
  });

  it("says LinkedIn's number for a company was kept, and when another was read (1.254.9)", () => {
    const page = "https://www.linkedin.com/company/northwind-trading/";
    expect(describe(entry("company.linkedin_number_kept", { page, linkedinCompanyId: { from: null, to: "111" } })))
      .toBe(`kept LinkedIn's number for the company, 111, read from ${page}`);
    expect(describe(entry("company.linkedin_number_kept", { page, linkedinCompanyId: { from: "111", to: "222" } })))
      .toBe(`changed LinkedIn's number for the company from 111 to 222, read again from ${page}`);
  });

  it("says a merge took the owner from the duplicate, on contacts and companies too", () => {
    expect(describe(entry("contact.merged", { duplicateId: "cont_01dup", duplicateName: "Aisyah Rahman", filled: ["ownerId", "phone"] })))
      .toBe("merged in a duplicate record (Aisyah Rahman), taking owner, phone from it");
    expect(describe(entry("company.merged", { duplicateId: "comp_01dup", duplicateName: "Maju Foods Bhd", filled: ["ownerId"] })))
      .toBe("merged in a duplicate record (Maju Foods Bhd), taking owner from it");
    expect(describe(entry("company.merged_into", { keptId: "comp_01keep" }))).toBe("merged this record into another one");
  });
});

group("the one duplicate check in the timeline (1.192.0)", () => {
  it("says how someone already here came in again, and what it filled", () => {
    expect(describe(entry("candidate.joined", { by: "email", via: "cv_import", duplicateId: "cand_01dup" })))
      .toBe("added a CV import to this candidate (the same email)");
    expect(describe(entry("candidate.joined", { by: "phone", via: "spreadsheet", filled: ["phone", "linkedinUrl"] })))
      .toBe("added a spreadsheet row to this candidate (the same phone and name), filling in phone, LinkedIn");
    expect(describe(entry("candidate.duplicate_flagged", { otherId: "cand_01other", reason: "same_phone", via: "careers" })))
      .toBe("put this candidate on the list of possible duplicates to review: another candidate has the same phone number and another name");
    expect(describe(entry("candidate.duplicate_flagged", { otherId: "cand_01other", reason: "same_email", via: "jobadder" })))
      .toBe("put this candidate on the list of possible duplicates to review: another candidate has the email JobAdder has for them and another name");
    expect(describe(entry("candidate.contact_filled", { filled: ["phone"], from: "sender" })))
      .toBe("filled in the empty phone from who sent the CV (a WhatsApp chat or an email)");
  });
});

group("the JobAdder archive in the timeline (1.196.0)", () => {
  it("says a candidate was brought in from JobAdder, or joined from their JobAdder record", () => {
    expect(describe(entry("candidate.created", { via: "jobadder" }))).toBe("brought this candidate into HyPlug from their JobAdder record");
    expect(describe(entry("candidate.created", {}))).toBe("added this record");
    expect(describe(entry("candidate.joined", { by: "email", via: "jobadder", filled: ["phone"] })))
      .toBe("added their JobAdder record to this candidate (the same email), filling in phone");
  });

  it("says a job's stages changed, and when they are JobAdder's (1.286.0)", () => {
    expect(describe(entry("job.stages_changed", { source: "template", templateId: "stpl_1", via: "JobAdder import" })))
      .toBe("gave this job JobAdder's stages, as its people from JobAdder were put on it");
    expect(describe(entry("job.stages_changed", { source: "job", templateId: null, stages: 5 }))).toBe("changed this job's stages");
  });
});

group("what a CV changed in the timeline", () => {
  const read = entry("candidate.updated_from_cv", {
    documentId: "doc_01jbz6w0m0k8q9x2r3s4t5v6w7", location: { from: null, to: "Penang" }, skills: { from: ["SPC"], to: ["SPC", "Audits"] }, workHistory: { from: 0, to: 3 },
  });

  it("says it was their CV, never the document's id", () => {
    expect(describe(read)).toBe("changed location from — to Penang; changed skills from SPC to SPC, Audits; changed work history from 0 to 3, read from their CV");
    expect(describe(entry("candidate.updated_from_cv", { documentId: "doc_01jbz6w0m0k8q9x2r3s4t5v6w7" }))).toBe("updated_from_cv");
  });

  it("names only which details changed where there is little room", () => {
    expect(briefly(read)).toBe("changed location, skills and work history, read from their CV");
    expect(briefly(entry("candidate.updated", { currentTitle: { from: "Accountant", to: "Senior Accountant" } }))).toBe("changed current title");
    expect(briefly(entry("candidate.owner_changed", { ownerId: { from: null, to: "usr_1" } }))).toBe("changed owner");
    expect(briefly(entry("candidate.compensation_updated", { compensation: { changed: true, redacted: true } }))).toBe("changed the salary details");
    expect(briefly(entry("note.created", {}))).toBeNull();
    expect(briefly(entry("candidate.tagged", { tag: "night shifts" }))).toBe("tag: night shifts");
  });
});

group("replies to a note in the timeline (1.305.0)", () => {
  it("leaves one written to its note, and says when one was edited or deleted, never its words", () => {
    expect(describe(entry("note.reply_created", { noteId: "note_1", replyId: "nrep_1", kind: "general" }))).toBeNull();
    expect(describe(entry("note.reply_updated", { noteId: "note_1", replyId: "nrep_1", kind: "general", changed: ["body"] }))).toBe("edited a reply to a note");
    expect(describe(entry("note.reply_deleted", { noteId: "note_1", replyId: "nrep_1", kind: "general" }))).toBe("deleted a reply to a note");
  });
});

group("what happened with a contact or a company, in words", () => {
  it("says what a check of an email address found, never its codes", () => {
    expect(describe(entry("contact.mailbox_checked", { status: "invalid", outcome: "no_domain" }))).toBe("checked their email address: emails to it bounce");
    expect(describe(entry("contact.mailbox_checked", { status: "accepted", outcome: "accepted" }))).toBe("checked their email address: it works");
    expect(describe(entry("contact.mailbox_checked", { status: "greylisted" }))).toBe("checked their email address: no answer yet");
  });

  it("names a change of industries or a file by what it is, not by a count or an id", () => {
    expect(describe(entry("company.industries_saved", { categoryCount: 1 }))).toBe("changed the industries");
    expect(describe(entry("candidate.industries_saved", { categoryCount: 2 }))).toBe("changed the industries");
    expect(describe(entry("company.document_added", { documentId: "cdoc_1", section: "other", fileName: "Rate card.pdf" }))).toBe("added the file Rate card.pdf");
    expect(describe(entry("contact.file_added", { attachmentId: "att_1", fileName: "Org chart.pdf" }))).toBe("added the file Org chart.pdf");
    expect(describe(entry("job.file_deleted", { attachmentId: "att_1", fileName: "Brief.pdf" }))).toBe("deleted the file Brief.pdf");
    expect(describe(entry("jobadder.contact_files", { record: "jar_1", attachments: ["att_1", "att_2"] }))).toBe("brought 2 files over from JobAdder");
    expect(describe(entry("jobadder.job_files", { record: "jar_1", attachments: ["att_1"] }))).toBe("brought a file over from JobAdder");
    expect(describe(entry("company.hr_scan_started", { country: "Malaysia", keywords: ["hr"], pages: 3 }))).toBe("looked for its HR people on LinkedIn");
  });

  it("says in few words beside a list that the terms changed", () => {
    expect(briefly(entry("company.terms_saved", { rates: { from: [], to: ["20%"] }, salaryCurrency: { from: "", to: "MYR" } }))).toBe("changed the terms");
  });
});

group("the job brief in the timeline (1.308.0)", () => {
  const edited = (changed: string[], to = true, kind = "client_meeting") => describe(entry("note.updated", { noteId: "note_1", kind, changed, jobBrief: { from: !to, to } }));
  it("says that a call was tagged, or no longer, and beside what else was changed", () => {
    expect(edited(["jobBrief"])).toBe("tagged a client meeting Job brief");
    expect(edited(["jobBrief"], false, "bd_call")).toBe("took the tag Job brief off a business development call");
    expect(edited(["body", "jobBrief"])).toBe("edited a client meeting (what was written, tagged Job brief)");
    expect(edited(["body", "jobBrief"], false)).toBe("edited a client meeting (what was written, the tag Job brief taken off)");
  });
  it("says on the job that a call was chosen as its brief, or taken off, never which words", () => {
    expect(describe(entry("job.brief_chosen", { noteId: "note_1" }))).toBe("chose a call with the client as this job's brief");
    expect(describe(entry("job.brief_removed", { noteId: "note_1" }))).toBe("took a call with the client off this job's brief");
  });
});

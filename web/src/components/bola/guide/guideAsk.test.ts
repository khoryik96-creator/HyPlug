import { describe, expect, it } from "vitest";

import type { Permission } from "../../../api/client";
import { ROUTES } from "../../../routes";
import { fromHere, showAsk, showPlace, tourFor } from "./guideAsk";
import { TOURS } from "./tours";

const ALL = [...new Set(ROUTES.flatMap((r) => [r.permission, r.orPermission]).concat(TOURS.flatMap((t) => t.needs ?? [])))].filter((p): p is Permission => Boolean(p));
const id = (q: string, hash = "#/") => showAsk(q, hash, ALL)?.id;

describe("what a question asks to be shown", () => {
  // The owner's own examples, then what recruiters are likely to type.
  it.each([
    ["how do I blind Cv", "blind-cv"], ["how do I do the alignment on CV", "align-cv"], ["how to send email", "email-new"],
    ["how do i search", "search"], ["how to open calendar", "place #/calendar"], ["how do I edit a candidate", "edit-candidate"],
    ["How can I justify the paragraphs in a CV?", "align-cv"], ["how do I hide the name on a resume", "blind-cv"],
    ["how do I format a CV?", "format-cv"], ["how do i send an email to a candidate", "email-candidate"],
    ["how to move someone to the next stage", "move-candidate"],
    ["how do I add a candidate to a job", "add-to-job"], ["how do I add a job?", "add-job"], ["how do I create a new job order", "add-job"],
    ["how do i upload cvs", "upload-cv"], ["how do I add a new client", "add-company"], ["how do I add a contact", "add-contact"],
    ["how do I add an appointment in the calendar", "appointment"], ["how to change status of candidate", "candidate-status"],
    ["how do i add notes", "note"], ["how do I sort contacts by role", "columns-contacts"], ["how do I sort companies by category?", "columns-companies"], ["how to add columns", "columns-candidates"], ["how do I export candidates to excel", "export"],
    ["macam mana nak tambah calon", "upload-cv"], ["show me how to do a reference check", "reference-check"],
    ["Hey Bola, can you show me how to make a folder", "folders"], ["how do I merge duplicate candidates", "duplicates"],
    ["how do I change my password", "place #/account#your-password"], ["how do I add my email signature?", "place #/account#email-signature"],
    ["where is the audit log?", "place #/settings/audit-log"], ["where's reports", "place #/reports"], ["open settings", "place #/account"],
    ["take me to the calendar", "place #/calendar"], ["buka kalendar", "place #/calendar"], ["open companies", "place #/companies"],
    ["how do I find email templates", "place #/email-templates"], ["show me around", "around"], ["how do I use this ATS?", "around"], ["how to navigate the ats", "around"],
    // Near each other: what is asked for is told from what it is about.
    ["how do I make bola bigger?", "bola-size"], ["how to adjust bola size", "bola-size"], ["how do I make the ball smaller", "bola-size"], ["how do I change how bola looks", "bola-look"], ["how do I change bola's colour", "bola-look"],
    ["how to edit a company", "edit-company"], ["how to edit contact", "edit-contact"], ["how to edit job", "edit-job"], ["how do I close a job", "job-status"],
    ["how do I email the client a cv", "email-client"], ["how do I download the formatted cv", "download-cv"], ["how to edit cv template", "place #/cv-templates"],
    ["how do I whatsapp a candidate", "whatsapp"], ["how do I whatsapp a candidate about a job without naming the client", "whatsapp-job"], ["how do I whatsapp someone about a role", "whatsapp-job"], ["how do I reach out to a candidate for a job", "whatsapp-job"], ["how do I whatsapp a client about a job", "whatsapp-contact"],
    ["how do I make a claim", "claim"], ["how do I add a new team member", "invite"], ["how to schedule interview", "interview"], ["how do I post a job on linkedin", "job-ad"],
    ["how do I remove a candidate from a job", "move-candidate"], ["how to delete a candidate", "delete-candidate"], ["how do I change pipeline stages", "place #/settings/stages"],
    ["how do I log a bd call", "contact-call"], ["how do I find the hr of a company", "find-hr"], ["how do I export jobs", "export-jobs"], ["how do I sign out", "sign-out"], ["how to add a placement", "placement"], ["how do I send an invoice", "invoice"],
    ["where is backup", "place #/backups"], ["how do I merge two companies", "merge-companies"], ["how do I restore a deleted candidate", "place #/bin"], ["how do I change the logo on the cv", "place #/cv-templates"],
  ])("%s", (q, want) => { expect(id(q)).toBe(want); });

  it.each(["open Dana Lim", "open Claude", "where is Claude", "show me candidates in Penang", "who needs a call today?", "find data engineers in KL", "how do I approach a candidate who rejected our offer?",
    "how many jobs are open?", "is Dana Lim a fit for the DevOps job?", "how do I convince a client to add salary?", "where is Dana Lim now?", "show me all open jobs at Northwind",
    "what is the best way to reject a candidate politely", "thanks", "where's the Finance Manager job at?", "search data engineer snowflake"])("leaves to the chat: %s", (q) => {
    expect(id(q)).toBeUndefined();
  });

  it("shows editing for the record open when nothing is named, else for a candidate", () => {
    const shown = (q: string, hash: string) => showAsk(q, hash, ALL)?.id;
    for (const q of ["how to change", "how to do edit", "How do I edit this?", "how can I make changes here", "macam mana nak tukar"]) {
      expect(shown(q, "#/jobs/jo_1"), q).toBe("edit-job");
      expect(shown(q, "#/companies/comp_1"), q).toBe("edit-company");
      expect(shown(q, "#/contacts/cont_1"), q).toBe("edit-contact");
      expect(shown(q, "#/"), q).toBe("edit-candidate");
    }
    expect(shown("how do I change my password", "#/jobs/jo_1")).not.toBe("edit-job"); // something is named
    expect(showAsk("how to change", "#/jobs/jo_1", ["jobs:read"])).toBeNull();
  });

  // 1.267.0: what was missing, found by going through Help and every page's buttons.
  it.each([
    ["how do I upload a CV for an existing candidate", "attach-cv"], ["how do I add a certificate to a candidate", "attach-cv"], ["how do I edit a formatted CV", "edit-cv"], ["how to edit a CV", "edit-cv"],
    ["how do I compare two CVs", "compare-cvs"], ["how do I delete a CV", "delete-file"], ["how do I set the main CV", "main-cv"], ["how do I do an update call", "update-call"], ["how do I do a screening call", "screening-call"],
    ["how do I do an internal interview", "internal-interview"], ["how do I set work rights", "work-rights"], ["how do I reschedule an interview", "reschedule"], ["how do I cancel an interview", "reschedule"],
    ["how do I give interview feedback", "feedback"], ["how do I make an offer", "offer"], ["how do I send a booking link", "booking-link"], ["how can I let a candidate pick a time", "booking-link"],
    ["how do I change the owner of a job", "owner-job"], ["how do I assign a job to another recruiter", "owner-job"], ["how do I assign a candidate to a job", "add-to-job"], ["how do I transfer a client to my colleague", "owner-company"],
    ["how do I add a note to a job", "note-job"], ["how do I add a note on a company", "note-company"], ["how do I write a note for a contact", "note-contact"], ["how do I tag my colleague in a note", "tag-teammate"],
    ["how do I filter candidates by notice period", "filters"], ["how do I sort candidates", "columns-candidates"], ["how do I use AI search", "ai-search"], ["how do I match candidates to a JD", "ai-search"],
    // 1.268.0: the owner's "how to source on ats" and "how to upload benefits".
    ["how to source on ats", "source"], ["how do I source candidates?", "source"], ["how do I source for a job", "source"], ["what are the ways of sourcing", undefined], ["show me how to do sourcing", "source"], ["how to headhunt", "source"],
    ["how do I source a candidate from LinkedIn", "linkedin"], ["how do I filter by source", "filters"],
    ["how to upload benefits", "benefits"], ["how do I upload a client's benefits document", "benefits"], ["how do I add benefits", "benefits"], ["how do I edit the benefits template", "place #/settings/lists#company-benefits-template"],
    ["how do I find candidates for a job", "possible"], ["how do I import candidates from excel", "import-sheet"], ["how do I import a spreadsheet", "import-sheet"], ["how do I add a candidate from LinkedIn", "linkedin"],
    ["how do I see my activity", "my-activity"], ["how do I check my calls", "my-activity"], ["how do I export reports", "export-reports"], ["how do I export placements", "export-placements"],
    ["how do I follow up a lead", "leads-today"], ["how do I see my notifications", "bell"], ["how do I see what's new", "whats-new"], ["how do I email a contact", "email-contact"], ["how do I set the fee of a client", "terms"], ["how to upload terms of business", "terms"], ["how do I import a TOB file", "terms"], ["how do I fill in the client's terms", "terms"],
    ["how do I change the stages of a job", "job-stages"], ["how do I change a candidate's stage", "move-candidate"], ["how do I approve claims", "approve-claims"],
    ["how do I set a reminder to call someone back", "reminder"], ["how do I move a candidate to offer", "move-candidate"], ["how do I upload a job description", "add-job"], ["how do I add a job from an old spreadsheet", "add-job"],
    ["how do I turn off notifications", "place #/account#notifications"], ["how do I set my booking hours", "place #/account#booking-hours"],
    // 1.268.0: "for bola tutorial still alot missing. Like how do I change industry tagging, making calls update calls reference check etc".
    ["how do I change industry tagging", "field-industry"], ["how do I change a company's industry", "company-fields"], ["how to edit industry list", "place #/industries"], ["how do I change specialization", "field-specialization"],
    ["how do I make a call", "calls"], ["how to make calls", "calls"], ["how do I log a call", "calls"], ["how do I record a call", "record-call"], ["how to do update calls", "update-call"], ["how do I do an update call", "update-call"],
    ["how to do reference checks", "reference-check"], ["how do I add a referee", "reference-check"], ["how do I do a screening call", "screening-call"], ["how do I get a call summary", "call-summary"], ["how do I call a client", "contact-call"],
    ["how do I change the notice period", "field-notice"], ["how do I change a phone number", "field-phone"], ["how do I change nationality", "field-nationality"], ["how do I mark a candidate as not looking", "candidate-status"],
    ["how do I reject a candidate", "reject-candidate"], ["how do I bulk reject candidates", "move-many"], ["how do I undo a rejection", "undo-reject"], ["how do I withdraw a candidate", "move-candidate"],
    ["how do I add a pipeline stage", "place #/settings/stages"], ["how do I submit a candidate", "email-client"], ["how do I share a cv", "email-client"], ["how do I send a mass email", "many-candidates"],
    ["how do I save an email template", "email-template"], ["how to create a new email template", "email-template"], ["how do I make my own email templates", "email-template"], ["how do I edit an email template", "email-template"],
    ["how do I reply to an email", "email-reply"], ["how do I schedule an email", "email-later"], ["how do I attach a file to an email", "email-later"], ["how do I send an email", "email-new"],
    ["how do I add bullets in a cv", "edit-cv"], ["how do I change the font of a cv", "edit-cv"], ["how do I catch up on a candidate", "catch-up"], ["how do I do a boolean search", "source"], ["how do I change a candidate's current company", "field-employer"], ["how do I add a task", "reminder"],
    ["how do I talk to Bola", "bola"], ["how do I move bola", "bola"], ["how do I turn off bola", "bola"], ["how do I teach bola", "bola"], ["how do I assign a recruiter to a job", "owner-job"], ["how do I see the leaderboard", "place #/reports"],
    ["how do I upload our logo", "place #/cv-templates"], ["how do I turn on two factor", "place #/account#two-step-sign-in"], ["how do I set up AI", "place #/ai-provider"], ["how do I see reports", "place #/reports"], ["how do I sync my calendar", "place #/email-connection"],
  ])("also %s: %s", (q, wanted) => { expect(id(q)).toBe(wanted); });

  it("takes the page open now when the question names none", () => {
    expect(["#/jobs/jo_1", "#/companies/comp_1", "#/contacts/cont_1", "#/candidates/cand_1", "#/"].map((h) => id("how do I add a note", h))).toEqual(["note-job", "note-company", "note-contact", "note", "note"]);
    expect(id("how do I change the owner", "#/jobs/jo_1")).toBe("owner-job");
    expect(id("how do I sort the list", "#/companies")).toBe("columns-companies");
    expect(id("how do I add a note to a job", "#/companies/comp_1")).toBe("note-job"); // what is said goes first
  });

  // A review of 1.266.0: one loose word of each group was enough, and these got the tutorial named here.
  it.each([
    ["how do I upload a CV for an existing candidate", "upload-cv"], ["how do I add a candidate's phone number", "upload-cv"], ["how do I add a photo to a candidate", "upload-cv"],
    ["how do I remove a job", "move-candidate"], ["how do I edit the email template for candidates", "edit-candidate"], ["how do I create a whatsapp template", "email-template"], ["how do I make a contact inactive", "add-contact"],
    ["how do I open a closed job", "add-job"], ["how do I update my profile?", "edit-candidate"], ["how do I change my details", "edit-candidate"],
  ])("%s: not %s", (q, wrong) => {
    for (const hash of ["#/", "#/candidates/cand_1"]) expect(showAsk(q, hash, ALL)?.id).not.toBe(wrong);
  });

  it("is not sure when the question has a word the tutorial says nothing of: the AI answers then", () => {
    const sure = (q: string) => { const t = showAsk(q, "#/", ALL); return t && !t.unsure; };
    for (const q of ["how do I blind a CV", "how do I add a job?", "how to change status of candidate", "How do I edit this?", "macam mana nak tambah calon", "how do i send an email to a candidate",
      "how do I blind a candidate's CV before sending to client", "how do I set a reminder to call someone back", "how do I assign a job to another recruiter", "how do I transfer a client to my colleague", "how do I upload a job description",
      "How can I justify the paragraphs in a CV?", "how do I log a meeting with a client"]) expect(sure(q), q).toBe(true);
    for (const q of ["how do I add a job from an old spreadsheet", "how do I export candidates with their payslips"]) expect(sure(q), q).toBe(false);
  });

  it("asks for no candidate when their call page is open already", () => {
    const from = (hash: string) => showAsk("how do I do a screening call?", hash, ALL)?.steps.map((s) => s.pick ?? s.into ?? "");
    expect(from("#/candidates/cand_1/screening")).toEqual(["screening", "", ""]);
    expect(from("#/candidates/cand_1/reference-check")).toContain("candidate");
  });

  it("shows nobody what their role cannot do", () => {
    expect(showAsk("how do I blind a CV", "#/", ["candidates:read"])).toBeNull();
    expect(showAsk("where is the audit log", "#/", ["candidates:read"])).toBeNull();
    expect(tourFor("how do I add a job", ["jobs:create"])?.id).toBe("add-job");
  });
});

describe("a tutorial starts from where the person is", () => {
  const blind = TOURS.find((t) => t.id === "blind-cv");
  if (!blind) throw new Error("no blind-cv");

  it("goes to Candidates and waits for one to be opened, or starts right there on a candidate's page", () => {
    const far = fromHere(blind, "#/jobs", ALL).steps;
    expect(far.find((s) => s.opens)?.opens).toBe("#/candidates");
    expect(far.filter((s) => s.pick).map((s) => s.pick)).toEqual(["candidate"]);
    expect(fromHere(blind, "#/candidates", ALL).steps[0]?.pick).toBe("candidate");
    expect(fromHere(blind, "#/candidates/cand_01abc?hl=SAP", ALL).steps).toEqual(blind.steps);
    expect(fromHere(blind, "#/candidates/cand_01abc/screening", ALL).steps[0]?.at?.name).not.toBe("CV & files"); // a call page is not their profile
  });

  it("leads into Settings from outside, and stays in it from inside", () => {
    const names = (hash: string) => showPlace("#/account#email-signature", hash, ALL)?.steps.map((s) => s.at?.name);
    expect(names("#/jobs")).toEqual(["Menu", "Your account", "Settings", "My settings", "Your account", "email-signature"]);
    expect(names("#/team")).toEqual(["My settings", "Your account", "email-signature"]);
    expect(names("#/account")).toEqual(["email-signature"]);
    expect(showPlace("https://elsewhere.example", "#/", ALL)).toBeNull();
  });

  it("finds pages under More", () => {
    expect(showAsk("where is reports", "#/", ALL)?.steps.map((s) => s.at?.name)).toEqual(["Menu", "More pages", "Reports", undefined]);
  });
});

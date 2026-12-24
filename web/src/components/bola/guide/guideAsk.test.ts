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
    ["how do I reject a candidate?", "move-candidate"], ["how to move someone to the next stage", "move-candidate"],
    ["how do I add a candidate to a job", "add-to-job"], ["how do I add a job?", "add-job"], ["how do I create a new job order", "add-job"],
    ["how do i upload cvs", "upload-cv"], ["how do I add a new client", "add-company"], ["how do I add a contact", "add-contact"],
    ["how do I add an appointment in the calendar", "appointment"], ["how to change status of candidate", "candidate-status"],
    ["how do i add notes", "note"], ["how do I sort contacts by role", "columns"], ["how do I export candidates to excel", "export"],
    ["macam mana nak tambah calon", "upload-cv"], ["show me how to do a reference check", "reference-check"],
    ["Hey Bola, can you show me how to make a folder", "folders"], ["how do I merge duplicate candidates", "duplicates"],
    ["how do I change my password", "place #/account#your-password"], ["how do I add my email signature?", "place #/account#email-signature"],
    ["where is the audit log?", "place #/settings/audit-log"], ["where's reports", "place #/reports"], ["open settings", "place #/account"],
    ["take me to the calendar", "place #/calendar"], ["buka kalendar", "place #/calendar"], ["open companies", "place #/companies"],
    ["how do I find email templates", "place #/email-templates"], ["show me around", "around"], ["how do I use this ATS?", "around"], ["how to navigate the ats", "around"],
    // Near each other: what is asked for is told from what it is about.
    ["how to edit a company", "edit-company"], ["how to edit contact", "edit-contact"], ["how to edit job", "edit-job"], ["how do I close a job", "job-status"],
    ["how do I email the client a cv", "email-client"], ["how do I download the formatted cv", "download-cv"], ["how to edit cv template", "place #/cv-templates"],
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

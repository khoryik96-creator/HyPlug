import { describe, expect, it } from "vitest";

import type { Application, Schemas } from "../../api/client";
import { offerWords, pickApplication, pickStage, withForm } from "./bolaOffers";

const app = (id: string, jobTitle: string, more: Partial<Application> = {}) =>
  ({ id, jobTitle, jobId: `job_${id}`, version: 1, stage: "screening", jobStatus: "open", ...more }) as Application;
type Step = Schemas["StageStep"];
const step = (key: string, label: string, stage: Step["stage"]): Step => ({ key, label, stage, category: stage });

describe("which application Bola's move is for", () => {
  it("is the job Bola named, by its title or words in it", () => {
    const apps = [app("a1", "Finance Manager"), app("a2", "Senior Accountant")];
    expect(pickApplication(apps, "finance manager")).toBe(apps[0]);
    expect(pickApplication(apps, "Accountant")).toBe(apps[1]);
  });

  it("is the only job they are on now when Bola named none, and never a closed one", () => {
    const apps = [app("a1", "Finance Manager"), app("a2", "Analyst", { stage: "rejected" }), app("a3", "Buyer", { jobStatus: "filled" })];
    expect(pickApplication(apps)).toBe(apps[0]);
    expect(pickApplication(apps, "Analyst")).toBe("none");
    expect(pickApplication([app("a1", "Finance Manager"), app("a2", "Buyer")])).toBe("several");
    expect(pickApplication([])).toBe("none");
  });
});

describe("where Bola's move lands", () => {
  const own = [step("s1", "Phone screen", "screening"), step("s2", "1st interview", "interview"), step("s3", "Final interview", "interview")];

  it("is the job's own stage of that name, sent with its key", () => {
    expect(pickStage(own, "custom", "final interview")).toEqual({ stage: "interview", step: "s3", label: "Final interview" });
  });

  it("is the first stage of a standard kind of that name", () => {
    expect(pickStage(own, "custom", "Interview")).toEqual({ stage: "interview", step: "s2", label: "1st interview" });
    expect(pickStage(own, "custom", "offer")).toEqual({ stage: "offer", label: "Offer" });
  });

  it("names only the stage on a job with the standard stages", () => {
    const standard = [step("interview", "Interview", "interview")];
    expect(pickStage(standard, "standard", "Interview")).toEqual({ stage: "interview", label: "Interview" });
  });

  it("is nowhere for an unknown or closed stage: Bola never rejects anyone", () => {
    expect(pickStage(own, "custom", "Rejected")).toBeUndefined();
    expect(pickStage(own, "custom", "Lunch")).toBeUndefined();
  });
});

describe("what a move asks for first", () => {
  it("is the offer's terms or the placement report, as on the candidate's page: Bola never goes there", () => {
    expect(withForm({ stage: "interview" }, "offer")).toBe("the offered salary and terms");
    expect(withForm({ stage: "offer" }, "placed")).toBe("the placement report");
  });

  it("is nothing for another stage, or within the stage they are at", () => {
    expect(withForm({ stage: "screening" }, "interview")).toBeUndefined();
    expect(withForm({ stage: "offer" }, "offer")).toBeUndefined();
    expect(withForm({ stage: "placed" }, "offer")).toBeUndefined();
  });
});

describe("offerWords for a candidate's reminder", () => {
  it("says its time of day, when one was said (1.253.13)", () => {
    const a = { kind: "remind" as const, label: "Candidate 1", candidateId: "can_dana", text: "Chase for documents", due: "2026-12-24" };
    const people = [{ label: "Candidate 1", candidateId: "can_dana", name: "Dana Lim" }];
    expect(offerWords({ ...a, at: "15:00" }, people)).toBe("Remind you on 2026-12-24 at 15:00 about Dana Lim: Chase for documents");
    expect(offerWords(a, people)).toBe("Remind you on 2026-12-24 about Dana Lim: Chase for documents");
  });
});

describe("offerWords for a pitch (1.281.0)", () => {
  it("says whom to and for which ad, and where the email is", () => {
    const a = { kind: "pitch" as const, label: "Candidate 1", candidateId: "can_dana", text: "Shah Alam · your client", job: "Senior Auditor", company: "Northwind Trading", leadId: "lead_1" };
    expect(offerWords(a, [{ label: "Candidate 1", candidateId: "can_dana", name: "Dana Lim" }]))
      .toBe("Pitch Dana Lim to Northwind Trading for Senior Auditor (the email is written: open it from Bola in HyPlug)");
  });
});

describe("offerWords for the recruiter's own reminder (1.234.0)", () => {
  it("says the day, the time when said, and what about", () => {
    const a = { kind: "remind_me" as const, label: "", candidateId: "", text: "Talk to the team", due: "2026-12-24" };
    expect(offerWords({ ...a, at: "15:00" }, [])).toBe("Remind you on 2026-12-24 at 15:00: Talk to the team");
    expect(offerWords(a, [])).toBe("Remind you on 2026-12-24: Talk to the team");
  });

  it("names the people it mentions, as the card does", () => {
    const a = { kind: "remind_me" as const, label: "", candidateId: "", text: "Call Candidate 1 about the offer", due: "2026-12-24" };
    expect(offerWords(a, [{ label: "Candidate 1", candidateId: "can_dana", name: "Dana Lim" }])).toBe("Remind you on 2026-12-24: Call Dana Lim about the offer");
  });
});

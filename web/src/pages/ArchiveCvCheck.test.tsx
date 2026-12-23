import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { groupLabel, orderGroups } from "../components/jobadder/cvCheck";
import { ok, renderWithClient } from "../test-utils";
import { ArchiveCvCheck, progressText, queuedText } from "./ArchiveCvCheck";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

type Group = Schemas["JobadderCvGroup"];
const g = (field: Group["field"], kind: Group["kind"], state: Group["state"], count: number): Group => ({ field, kind, state, count });

const CHECK: Schemas["JobadderCvCheck"] = { people: 1200, withResume: 950, read: 900, reading: 0, failed: 4,
  groups: [g("name", "fix", "accepted", 380), g("title", "fix", "skipped", 1), g("name", "conflict", "pending", 212)] };

// Made-up people.
const conflict = (id: string, ja: string, cv: string): Schemas["JobadderCvFix"] => ({ personId: id, jobadderName: ja, field: "name", kind: "conflict",
  reason: "mismatch", jobadderValue: ja, cvValue: cv, state: "pending", decidedAt: null });

const AI: Schemas["JobadderCvAi"] = { on: true, people: 1100, tokensPerCv: 3400, measured: "text", leftTokens: 1_600_000, offerCvs: 108, maxCvs: 461,
  spareTokens: 30_000, pricePerCv: null, currency: "MYR", budget: null };

function serve(check = CHECK, ai = AI) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/jobadder/cv-check" ? check
    : path === "/v1/jobadder/cv-check/ai" ? ai
    : { more: false, items: [conflict("jap_1", "Tan Wei Ming", "Lim Kok Seng"), conflict("jap_2", "Siti Aisyah", "Kavitha a/p Raman")] }))) as never);
}

describe("the archive's CV check words", () => {
  it("names each group with its count, in plain words", () => {
    expect(groupLabel(g("name", "conflict", "pending", 212))).toBe("212 names that don't match their CV");
    expect(groupLabel(g("name", "conflict", "pending", 1))).toBe("1 name that doesn't match their CV");
    expect(groupLabel(g("name", "fix", "accepted", 380))).toBe("380 names fixed from the CV");
    expect(groupLabel(g("title", "fix", "skipped", 2))).toBe("2 job titles fixes undone: JobAdder's kept");
    expect(groupLabel(g("name", "conflict", "accepted", 3))).toBe("3 names that didn't match: the CV's taken");
    expect(groupLabel(g("phone", "conflict", "skipped", 1))).toBe("1 phone number that didn't match: JobAdder's kept");
  });

  it("puts names that don't match first, then the fixes in use", () => {
    expect(orderGroups(CHECK.groups).map((x) => `${x.field} ${x.kind} ${x.state}`))
      .toEqual(["name conflict pending", "name fix accepted", "title fix skipped"]);
  });

  it("says how far the reading is and what a run queued", () => {
    expect(progressText({ ...CHECK, reading: 50 })).toBe("1,200 people in the archive, 950 with files of their own · 900 résumés read · 50 being read · 4 could not be read");
    expect(queuedText({ queued: 120, alreadyRead: 30, noResume: 1, tooLarge: 0, withAi: 0 }))
      .toBe("120 résumés queued to be read. 30 people read before are left as read; 1 person has no résumé.");
    expect(queuedText({ queued: 0, alreadyRead: 0, noResume: 0, tooLarge: 0, withAi: 0 })).toBe("Nothing new to read.");
    expect(queuedText({ queued: 950, alreadyRead: 0, noResume: 0, tooLarge: 0, withAi: 108 })).toBe("950 résumés queued to be read, 108 of them by the AI too.");
  });
});

describe("the archive's CV check page", () => {
  it("shows the groups, conflicts open, and accepts or skips one person or a whole group", async () => {
    serve();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ changed: 1 }));
    renderWithClient(<ArchiveCvCheck />);
    expect(await screen.findByText(/1,200 people in the archive/)).toBeTruthy();
    const conflicts = screen.getByRole("group", { name: "212 names that don't match their CV" });
    const tan = await within(conflicts).findByRole("row", { name: /Tan Wei Ming/ });
    expect(tan.textContent).toContain("Lim Kok Seng");
    expect(within(tan).getByRole("link", { name: "Tan Wei Ming" }).getAttribute("href")).toBe("#/jobadder/jap_1");
    fireEvent.click(within(tan).getByRole("button", { name: "Skip" }));
    await vi.waitFor(() => {
      expect(post).toHaveBeenCalledWith("/v1/jobadder/cv-check/decide", { body: { field: "name", kind: "conflict", state: "pending", accept: false, personIds: ["jap_1"] } });
    });
    const fixed = screen.getByRole("group", { name: "380 names fixed from the CV" });
    expect(fixed.hasAttribute("open")).toBe(false);
    fireEvent.click(within(fixed).getByRole("button", { name: "Undo all" }));
    await vi.waitFor(() => {
      expect(post).toHaveBeenCalledWith("/v1/jobadder/cv-check/decide", { body: { field: "name", kind: "fix", state: "accepted", accept: false, personIds: undefined } });
    });
    fireEvent.click(within(conflicts).getByRole("button", { name: "Accept all" }));
    await vi.waitFor(() => { expect(post).toHaveBeenCalledTimes(3); });
  });

  it("reads the archive's CVs, again when asked, and says what was queued", async () => {
    serve({ ...CHECK, groups: [] });
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ queued: 5, alreadyRead: 0, noResume: 2, tooLarge: 0, withAi: 0 }));
    renderWithClient(<ArchiveCvCheck />);
    expect(await screen.findByText("Every résumé read agrees with JobAdder: nothing to fix.")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Read again those read before" }));
    fireEvent.click(screen.getByRole("button", { name: "Read the archive's CVs" }));
    expect((await screen.findByRole("status")).textContent).toBe("5 résumés queued to be read. 2 people have no résumé.");
    expect(post).toHaveBeenCalledWith("/v1/jobadder/cv-check/read", { body: { again: true } });
  });

  it("uses no paid AI unless it is chosen, with what it takes and where it stops", async () => {
    serve();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ queued: 950, alreadyRead: 0, noResume: 0, tooLarge: 0, withAi: 50 }));
    renderWithClient(<ArchiveCvCheck />);
    expect(await screen.findByText("HyPlug's free rules read them: no paid AI is used unless you choose it here.")).toBeTruthy();
    const read = screen.getByRole("button", { name: "Read the archive's CVs" });
    fireEvent.click(read);
    await vi.waitFor(() => { expect(post).toHaveBeenLastCalledWith("/v1/jobadder/cv-check/read", { body: { again: false } }); });

    fireEvent.click(await screen.findByRole("checkbox", { name: "Have the paid AI read some of them too" }));
    const many = screen.getByRole("spinbutton", { name: "How many résumés" });
    expect((many as HTMLInputElement).value).toBe("108"); // at most a quarter of what is left
    expect(screen.getByText("About 367,000 tokens, of 1,600,000 left this month. It stops at 397,200; the free rules read the rest.")).toBeTruthy();
    expect(screen.getByText(/most recently active in JobAdder come first\. About 3,400 tokens a résumé, worked out from how long they are\./)).toBeTruthy();
    fireEvent.change(many, { target: { value: "5000" } });
    expect(screen.getByText("Between 1 and 461: that is what is left of this month's AI.")).toBeTruthy();
    expect(read).toHaveProperty("disabled", true);
    fireEvent.change(many, { target: { value: "50" } });
    fireEvent.click(read);
    await vi.waitFor(() => { expect(post).toHaveBeenLastCalledWith("/v1/jobadder/cv-check/read", { body: { again: false, aiCvs: 50 } }); });
  });

  it("says the money and how far the last budget is, and offers nothing once the month's AI is used up", async () => {
    serve(CHECK, { ...AI, measured: "company", tokensPerCv: 5000, pricePerCv: "0.0800", budget: { cvs: 200, tokens: 1_030_000, usedTokens: 412_500, read: 81, waiting: 119, startedAt: "2026-12-22T02:00:00Z" } });
    renderWithClient(<ArchiveCvCheck />);
    expect(await screen.findByText("The AI has read 81 of the 200 résumés chosen, using 412,500 of 1,030,000 tokens; 119 waiting.")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Have the paid AI read some of them too" }));
    expect(screen.getByText(/About 540,000 tokens \(about MYR 8\.64\)/)).toBeTruthy();
    expect(screen.getByText(/your company's own average/)).toBeTruthy();
    cleanup();

    serve(CHECK, { ...AI, leftTokens: 9_000, offerCvs: 0, maxCvs: 0 });
    renderWithClient(<ArchiveCvCheck />);
    expect(await screen.findByText("Too little of this month's AI is left for it to read any of them.")).toBeTruthy();
    expect(screen.getByText("HyPlug's free rules read them: no paid AI is used.")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /paid AI/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Read the archive's CVs" })).toHaveProperty("disabled", false);
  });
});

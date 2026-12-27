import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api, type ActivityEntry, type Schemas } from "../../api/client";
import { setToken } from "../../auth";
import { allowDialogs } from "../../components/whatsAppTestApi";
import { ok, sentBody } from "../../test-utils";
import { arif, CAN, dana, noteOn, openCvs, person, serve } from "./cvsTestApi";

beforeAll(allowDialogs);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const job = (n: number, more: Partial<Schemas["Application"]> = {}) => ({
  id: `appl_${String(n)}`, version: 1, jobId: `job_${String(n)}`, jobTitle: `Job ${String(n)}`, companyId: "comp_1", companyName: "Contoh Berhad", candidateId: "cand_1", candidateName: "Dana Lim",
  stage: "interview", step: "s_int", category: "interview", reason: null, reasonNote: null, jobStatus: "open", stageChangedAt: days(3), createdAt: days(9), updatedAt: days(3), ...more,
}) as Schemas["Application"];
const changed: ActivityEntry = { id: "aud_1", action: "candidate.updated", actorName: "Farah Aziz", at: days(2), changes: { location: { from: "Klang", to: "Shah Alam" } } };
const about = (name = "Dana Lim") => within(screen.getByRole("complementary", { name: `About ${name}` }));
const press = (tab: string) => { fireEvent.click(about().getByRole("tab", { name: new RegExp(`^${tab}`) })); };

describe("beside the CV", () => {
  it("Details: their pay, start and town, the last contact, their jobs and what happened lately", async () => {
    serve({ people: [person("cand_1", "Dana Lim", { residenceCountry: "MY", workAuthorizationStatus: "requires_visa", noticePeriod: { value: 0, unit: "day" } })], jobs: [job(1)], changes: [changed],
      notes: [noteOn("cand_1", "Free on Tuesday.\nAsks for RM 7,800.", { createdAt: days(1), kind: "screening" }), noteOn("cand_1", "Older note", { createdAt: days(30) })],
      get: (path) => (path === "/v1/pipeline/moves" ? { items: [{ id: "mv_1", jobTitle: "Job 1", companyName: "Contoh Berhad", fromStage: "screening", toStage: "interview", toStepName: "1st interview", toCategory: "interview", changedAt: days(3), changedByName: "Bea Lim" }] } : undefined) });
    openCvs();
    const panel = await screen.findByRole("tabpanel");
    expect(panel.textContent).toContain("Can startNowNo notice");
    expect(panel.textContent).toContain("Lives inShah AlamMalaysia · Needs pass");
    await waitFor(() => { expect(panel.textContent).toContain("Screening call, yesterdayFree on Tuesday. · Asks for RM 7,800.by Bea Lim"); });
    expect(within(panel).getByRole("link", { name: /^Job 1/ }).getAttribute("href")).toBe("#/jobs/job_1");
    expect(await within(panel).findByText(/Farah Aziz changed location/)).toBeTruthy();
    expect(within(panel).getByText(/Bea Lim moved them to 1st interview for Job 1, Contoh Berhad/)).toBeTruthy();
    expect(panel.textContent, "not from what to what").not.toContain("Klang");
    fireEvent.click(within(panel).getByRole("button", { name: "All 2 notes" }));
    expect(about().getByRole("tab", { name: /^Notes/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("Notes: the latest first, each opened in its place, changed and deleted there", async () => {
    const mine = noteOn("cand_1", "Older note", { authorId: "usr_1", createdAt: days(30) });
    setToken(`h.${btoa(JSON.stringify({ tid: "tnt_1", sub: "usr_1", jti: "sess_1", exp: 4_000_000_000 })).replace(/=+$/, "")}.s`); // who they are
    const may = [...CAN, "notes:update", "notes:delete"] as const;
    serve({ people: [dana], notes: [mine, noteOn("cand_1", "Newest note", { createdAt: days(1) })], permissions: [...may] });
    openCvs({ permissions: [...may], meId: "usr_1" });
    await screen.findByText("the CV of cand_1");
    await waitFor(() => { expect(about().getByRole("tab", { name: /^Notes/ }).textContent).toBe("Notes 2"); });
    press("Notes");
    const list = about().getByRole("list", { name: "Notes and calls" });
    expect([...list.querySelectorAll(".activity-preview")].map((p) => p.textContent)).toEqual(["Newest note", "Older note"]);
    fireEvent.click(within(list).getByRole("button", { name: /Older note/ }));
    expect(list.children[2]?.className, "right under its row").toBe("cvs-note-open");
    const open = within(list.children[2] as HTMLElement);
    expect(open.getByRole("button", { name: "Delete note" })).toBeTruthy();
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...mine, body: "Older note, corrected", version: 2 }));
    fireEvent.click(open.getByRole("button", { name: "Edit" }));
    fireEvent.change(open.getByRole("textbox", { name: "Note" }), { target: { value: "Older note, corrected" } });
    fireEvent.click(open.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ body: "Older note, corrected" });
    fireEvent.click(within(list).getByRole("button", { name: /Older note/, pressed: true }));
    expect(list.querySelector(".cvs-note-open"), "pressed again: folded").toBeNull();
  });

  it("Activity: who changed what and where they moved, with the way to all of it", async () => {
    serve({ people: [dana], changes: [changed] });
    openCvs();
    await screen.findByText("the CV of cand_1");
    press("Activity");
    const list = about().getByRole("list", { name: "What happened, the latest first" });
    await waitFor(() => { expect(list.textContent).toBe("Farah Aziz changed location2 days ago"); });
    expect(about().getByRole("link", { name: "Notes and activity on their profile" }).getAttribute("href")).toBe("#/candidates/cand_1?tab=activity");
  });

  it("Jobs: those they are on, how long in the stage and the next interview, then those that are over", async () => {
    const next = new Date(Date.now() + 2 * 86_400_000).toISOString();
    serve({ people: [dana], jobs: [job(1), job(2, { stage: "rejected", reason: "salary_mismatch", stageChangedAt: "2026-10-05T12:00:00Z" }), job(3, { jobStatus: "filled", stageChangedAt: "2026-08-05T12:00:00Z" })],
      get: (path) => (path === "/v1/applications/{applicationId}/interviews" ? { items: [{ id: "int_1", startsAt: next, status: "scheduled" }] } : undefined) });
    openCvs();
    await screen.findByText("the CV of cand_1");
    await waitFor(() => { expect(about().getByRole("tab", { name: /^Jobs/ }).textContent, "only those they are on now").toBe("Jobs 1"); });
    press("Jobs");
    expect(about().getByRole("link", { name: /^Job 1/ }).textContent).toContain("In this stage for 3 days");
    const over = about().getByText("Earlier").closest("section") as HTMLElement;
    expect([...over.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Job 2Contoh BerhadRejected (salary does not match), 5 Oct 2026", "Job 3Contoh BerhadJob filled, 5 Aug 2026"]);
    expect(about().getByRole("link", { name: "Move them on, on their profile" }).getAttribute("href")).toBe("#/candidates/cand_1?tab=jobs");
  });

  it("the tab chosen stays from person to person", async () => {
    serve({ people: [dana, arif] });
    openCvs();
    await screen.findByText("the CV of cand_1");
    press("Jobs");
    expect(about().getByText("On no job now.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("the CV of cand_2");
    expect(about("Arif Rahman").getByRole("tab", { name: "Jobs" }).getAttribute("aria-selected")).toBe("true");
  });

  it("has only the tabs a role may see, and asks the server for nothing else", async () => {
    const { reads } = serve({ people: [dana] });
    openCvs({ permissions: ["candidates:read", "documents:read"] });
    await screen.findByText("the CV of cand_1");
    expect(about().getAllByRole("tab").map((t) => t.textContent)).toEqual(["Details"]);
    expect(screen.queryByLabelText("Note"), "nor a box to write in").toBeNull();
    for (const path of ["/v1/notes", "/v1/activity", "/v1/pipeline/moves", "/v1/candidates/{candidateId}/applications"]) expect(reads.mock.calls.some((c) => c[0] === path), path).toBe(false);
  });

  it("saves a note on them from one line, and it is there at once", async () => {
    const notes = [noteOn("cand_1", "Before", { createdAt: days(3) })];
    serve({ people: [dana], notes });
    vi.mocked(api.POST).mockImplementation(((path: string, init: { body: { body: string } }) => {
      if (path === "/v1/notes") notes.push(noteOn("cand_1", init.body.body, { createdAt: days(0) }));
      return Promise.resolve(ok({ id: "note_new" }));
    }) as never);
    openCvs();
    await screen.findByText("the CV of cand_1");
    press("Notes");
    const box = screen.getByLabelText<HTMLTextAreaElement>("Note");
    expect([box.rows, box.placeholder]).toEqual([1, "Write a note"]);
    fireEvent.change(box, { target: { value: "Rang, no answer" } });
    expect(box.rows, "more room once written in").toBe(3);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Rang, no answer", { selector: ".activity-preview" })).toBeTruthy();
    expect(box.value).toBe("");
  });
});

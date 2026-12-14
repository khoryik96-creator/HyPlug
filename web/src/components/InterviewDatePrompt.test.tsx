import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Application, type Permission } from "../api/client";
import { failure, ok, renderWithClient, sentBody, testMe } from "../test-utils";
import { CandidateApplications } from "./CandidateApplications";
import { asksDate, interviewTitle } from "./InterviewDatePrompt";
import { PipelineBoard } from "./PipelineBoard";

// Moving a candidate to an interview stage offers to note when the interview is (1.147.0).
beforeEach(() => { localStorage.setItem("hp.pipelineView", "board"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const app = (over: Partial<Application>): Application => ({
  id: "appl_01jbz6w0m0k8q9x2r3s4t5v6w1", version: 3, jobId: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7", jobTitle: "Auditor", companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7",
  companyName: "Maybank", candidateId: "cand_01jbz6w0m0k8q9x2r3s4t5v6w1", candidateName: "Siti Aisyah", candidateTitle: "Accountant", candidateAvailability: null, stage: "screening",
  reason: null, reasonNote: null, category: null, channel: null, stageChangedAt: new Date().toISOString(), createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
  ...over,
});
const siti = app({});
const ali = app({ id: "appl_01jbz6w0m0k8q9x2r3s4t5v6w2", candidateId: "cand_01jbz6w0m0k8q9x2r3s4t5v6w2", candidateName: "Ali Hassan" });
const RECRUITER: Permission[] = ["pipeline:read", "pipeline:update", "interviews:schedule", "calendars:use"];
const SOURCER: Permission[] = ["pipeline:read", "pipeline:update"];
const me = testMe(RECRUITER);

function mockApi(apps: Application[], permissions: Permission[], interview: () => never = () => ok({ id: "intv_1", startsAt: "2026-12-15T02:00:00Z" })) {
  let items = apps; // as the API has them: a move shows when the lists are fetched again
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/me") return Promise.resolve(ok(testMe(permissions)));
    if (path === "/v1/jobs/{jobId}/applications" || path === "/v1/candidates/{candidateId}/applications") return Promise.resolve(ok({ items }));
    return Promise.resolve(ok({ items: [] }));
  }) as never);
  return vi.spyOn(api, "POST").mockImplementation(((path: string, init: { params: { path: { applicationId: string } }; body: { stage: Application["stage"] } }) => {
    if (path === "/v1/applications/{applicationId}/interviews") return Promise.resolve(interview());
    items = items.map((a) => (a.id === init.params.path.applicationId ? { ...a, stage: init.body.stage, version: a.version + 1 } : a));
    return Promise.resolve(ok(items.find((a) => a.id === init.params.path.applicationId)));
  }) as never);
}
const board = (apps: Application[], permissions = RECRUITER) => {
  const post = mockApi(apps, permissions);
  renderWithClient(<PipelineBoard jobId={siti.jobId} canUpdate permissions={permissions} />);
  return post;
};
const pick = async (name: string) => {
  fireEvent.click((await screen.findByRole("link", { name })).closest(".board-line") as Element);
};
const moveChosen = (stage: string) => {
  fireEvent.change(screen.getByRole("combobox", { name: "Move the chosen candidates" }), { target: { value: stage } });
};
const paths = (post: ReturnType<typeof mockApi>) => post.mock.calls.map((c) => (c as unknown[])[0]);
const interviewCalls = (post: ReturnType<typeof mockApi>) => post.mock.calls.filter((c) => (c as unknown[])[0] === "/v1/applications/{applicationId}/interviews");

describe("moving to Interview on the board offers an interview date", () => {
  it("a date entered puts the interview on the recruiter's calendar; the move itself went through first", async () => {
    const post = board([siti]);
    await pick("Siti Aisyah");
    moveChosen("interview");
    const prompt = await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    expect(paths(post), "moved before being asked").toEqual(["/v1/applications/{applicationId}/move"]);
    const add = within(prompt).getByRole("button", { name: "Add to my calendar" });
    expect(add).toHaveProperty("disabled", true); // no date yet
    fireEvent.change(within(prompt).getByLabelText("Interview date"), { target: { value: "2026-12-15" } });
    fireEvent.click(within(prompt).getByRole("button", { name: "Phone" }));
    await waitFor(() => { expect(add).toHaveProperty("disabled", false); });
    fireEvent.click(add);
    await waitFor(() => { expect(interviewCalls(post)).toHaveLength(1); });
    const [, init] = interviewCalls(post)[0] as unknown as [string, { params: { path: { applicationId: string } }; body: Record<string, unknown> }];
    expect(init.params.path.applicationId).toBe(siti.id);
    expect(init.body).toMatchObject({
      title: "Interview: Siti Aisyah, Auditor at Maybank", durationMinutes: 60, mode: "phone", interviewerIds: [me.user.id], ignoreClashes: false,
      startsAt: new Date("2026-12-15T10:00").toISOString(),
    });
    expect(await within(prompt).findByRole("status")).toHaveProperty("textContent", expect.stringContaining("on your calendar") as string);
    expect(paths(post), "blocks the recruiter's time only: no invitation sent to the candidate")
      .toEqual(["/v1/applications/{applicationId}/move", "/v1/applications/{applicationId}/interviews"]);
    fireEvent.click(within(prompt).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("region", { name: "Interview date for Siti Aisyah" })).toBeNull();
  });

  it("is optional: Skip leaves the candidate moved and books nothing", async () => {
    const post = board([siti]);
    await pick("Siti Aisyah");
    moveChosen("interview");
    const prompt = await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    fireEvent.click(within(prompt).getByRole("button", { name: "Skip, no date yet" }));
    expect(screen.queryByRole("region", { name: "Interview date for Siti Aisyah" })).toBeNull();
    expect(paths(post)).toEqual(["/v1/applications/{applicationId}/move"]);
  });

  it("several moved at once are asked one after the other, and Skip all stops asking", async () => {
    const post = board([siti, ali]);
    await pick("Siti Aisyah");
    await pick("Ali Hassan");
    moveChosen("interview");
    const first = await screen.findByRole("region", { name: /^Interview date for / });
    fireEvent.click(within(first).getByRole("button", { name: "Skip" }));
    const second = await screen.findByRole("region", { name: /^Interview date for / });
    expect(second.getAttribute("aria-label")).not.toBe(first.getAttribute("aria-label"));
    expect(within(second).queryByRole("button", { name: /Skip all/ })).toBeNull(); // the last one
    cleanup();

    board([siti, ali]);
    await pick("Siti Aisyah");
    await pick("Ali Hassan");
    moveChosen("interview");
    fireEvent.click(within(await screen.findByRole("region", { name: /^Interview date for / })).getByRole("button", { name: "Skip all 2" }));
    expect(screen.queryByRole("region", { name: /^Interview date for / })).toBeNull();
    expect(interviewCalls(post)).toHaveLength(0);
  });

  it("is not offered to one who may not schedule interviews (a sourcer moves only)", async () => {
    const post = board([siti], SOURCER);
    await pick("Siti Aisyah");
    moveChosen("interview");
    await waitFor(() => { expect(paths(post)).toEqual(["/v1/applications/{applicationId}/move"]); });
    expect(screen.queryByRole("region", { name: /^Interview date for / })).toBeNull();
  });

  it("a clash is shown, and Add it anyway books it all the same", async () => {
    let calls = 0;
    const post = mockApi([siti], RECRUITER, () => (calls++ < 2
      ? failure("INTERVIEW_CLASH", "Busy then.", { clashes: [{ title: "Interview: Ali Hassan", startsAt: "2026-12-15T02:00:00Z", interviewers: ["Demo"] }], calendarBusy: [], calendarStale: [] }, 409)
      : ok({ id: "intv_1", startsAt: "2026-12-15T02:00:00Z" })));
    renderWithClient(<PipelineBoard jobId={siti.jobId} canUpdate permissions={RECRUITER} />);
    await pick("Siti Aisyah");
    moveChosen("interview");
    const prompt = await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    fireEvent.change(within(prompt).getByLabelText("Interview date"), { target: { value: "2026-12-15" } });
    fireEvent.click(within(prompt).getByRole("button", { name: "Add to my calendar" }));
    expect(await within(prompt).findByText(/Interview: Ali Hassan/)).toBeTruthy();
    expect(within(prompt).queryByRole("button", { name: "Add to my calendar" }), "one way on: add it anyway").toBeNull();
    fireEvent.change(within(prompt).getByLabelText("Interview date"), { target: { value: "2026-12-16" } });
    expect(within(prompt).getByRole("button", { name: "Add to my calendar" }), "another day is checked again").toBeTruthy();
    expect(within(prompt).queryByRole("button", { name: "Add it anyway" })).toBeNull();
    fireEvent.click(within(prompt).getByRole("button", { name: "Add to my calendar" }));
    fireEvent.click(await within(prompt).findByRole("button", { name: "Add it anyway" }));
    await waitFor(() => { expect(interviewCalls(post)).toHaveLength(3); });
    expect(sentBody(post, 3)).toMatchObject({ ignoreClashes: true, startsAt: new Date("2026-12-16T10:00").toISOString() });
  });
});

describe("on the candidate's jobs", () => {
  it("Move to Interview offers the date under that job", async () => {
    const post = mockApi([siti], RECRUITER);
    renderWithClient(<CandidateApplications candidateId={siti.candidateId} canUpdate permissions={RECRUITER} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Move Siti Aisyah on Auditor" }), { target: { value: "interview" } });
    const prompt = await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    expect(prompt.closest("li")).toBeTruthy();
    expect(paths(post)).toEqual(["/v1/applications/{applicationId}/move"]);
  });

  it("names the job's own interview stage the candidate went to (1st Interview)", async () => {
    let moved = false;
    const cats = { version: "0", items: [{ key: "interview", label: "1st Interview", kind: "interview" }, { key: "interview_2", label: "2nd Interview", kind: "interview" }] };
    // A job with no template: one stage per category, as the server gives them.
    const stages = { jobId: siti.jobId, version: 0, source: "standard", templateId: null, templateName: null,
      steps: cats.items.map((c) => ({ key: c.key, label: c.label, stage: c.kind, category: c.key })) };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/me" ? me : path === "/v1/stage-categories" ? cats : path === "/v1/jobs/{jobId}/stages" ? stages
        : { items: [moved ? { ...siti, stage: "interview", category: "interview", step: "interview", version: 4 } : siti] },
    ))) as never);
    vi.spyOn(api, "POST").mockImplementation((() => { moved = true; return Promise.resolve(ok({ ...siti, stage: "interview", category: "interview", step: "interview", version: 4 })); }) as never);
    renderWithClient(<CandidateApplications candidateId={siti.candidateId} canUpdate permissions={RECRUITER} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Move Siti Aisyah on Auditor" }), { target: { value: "interview" } });
    const prompt = await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    expect(await within(prompt).findByRole("heading", { name: "Siti Aisyah is at 1st Interview: when is the interview?" })).toBeTruthy();
  });
});

describe("the questions follow the moves", () => {
  const drag = (name: string, to: string) => {
    fireEvent.dragStart(screen.getByRole("link", { name }).closest(".board-line") as Element, { dataTransfer: { setData: vi.fn() } });
    fireEvent.drop(screen.getByRole("list", { name: to }));
  };

  it("two candidates dragged to Interview one straight after the other are both asked", async () => {
    board([siti, ali]);
    await screen.findByRole("link", { name: "Ali Hassan" });
    drag("Siti Aisyah", "Interview");
    drag("Ali Hassan", "Interview"); // before Siti's move has answered
    const first = await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    fireEvent.click(await within(first).findByRole("button", { name: "Skip" }));
    expect(await screen.findByRole("region", { name: "Interview date for Ali Hassan" })).toBeTruthy();
  });

  it("moved on from Interview before answering, the candidate is no longer asked", async () => {
    board([siti]);
    await pick("Siti Aisyah");
    moveChosen("interview");
    await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    await pick("Siti Aisyah");
    moveChosen("submitted");
    await waitFor(() => { expect(screen.queryByRole("region", { name: "Interview date for Siti Aisyah" })).toBeNull(); });
  });

  it("on the candidate's jobs, one taken off that job no longer holds up the next question", async () => {
    const other = app({ id: "appl_01jbz6w0m0k8q9x2r3s4t5v6w3", jobId: "jo_01jbz6w0m0k8q9x2r3s4t5v6w8", jobTitle: "Finance Manager" });
    let items = [siti, other];
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? me : { items }))) as never);
    vi.spyOn(api, "POST").mockImplementation(((_: string, init: { params: { path: { applicationId: string } }; body: { stage: Application["stage"] } }) => {
      items = items.map((a) => (a.id === init.params.path.applicationId ? { ...a, stage: init.body.stage, version: 4 } : a));
      return Promise.resolve(ok(items.find((a) => a.id === init.params.path.applicationId)));
    }) as never);
    renderWithClient(<CandidateApplications candidateId={siti.candidateId} canUpdate permissions={RECRUITER} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Move Siti Aisyah on Auditor" }), { target: { value: "interview" } });
    await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    items = items.filter((a) => a.id !== siti.id); // taken off the Auditor job meanwhile
    fireEvent.change(screen.getByRole("combobox", { name: "Move Siti Aisyah on Finance Manager" }), { target: { value: "interview" } });
    await waitFor(() => { expect(screen.queryByRole("combobox", { name: "Move Siti Aisyah on Auditor" })).toBeNull(); });
    const prompt = await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    expect(within(prompt.closest("li") as HTMLElement).getByRole("link", { name: "Finance Manager" })).toBeTruthy();
  });

  it("several Outlook appointments in the way are said once, with how many", async () => {
    mockApi([siti], RECRUITER, () => failure("INTERVIEW_CLASH", "Busy then.", { clashes: [], calendarBusy: ["a", "b"], calendarStale: ["c"] }, 409));
    renderWithClient(<PipelineBoard jobId={siti.jobId} canUpdate permissions={RECRUITER} />);
    await pick("Siti Aisyah");
    moveChosen("interview");
    const prompt = await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    fireEvent.change(within(prompt).getByLabelText("Interview date"), { target: { value: "2026-12-15" } });
    fireEvent.click(within(prompt).getByRole("button", { name: "Add to my calendar" }));
    await within(prompt).findByRole("button", { name: "Add it anyway" });
    expect(within(prompt).getAllByRole("listitem").map((li) => li.textContent))
      .toEqual(["2 appointments in your calendar", "your Outlook has not synced lately, so you may be busy"]);
  });

  it("Add waits until it is known who you are", async () => {
    mockApi([siti], RECRUITER);
    vi.mocked(api.GET).mockImplementation(((path: string) => (path === "/v1/me" ? new Promise(() => undefined) : Promise.resolve(ok({ items: [siti] })))) as never);
    renderWithClient(<PipelineBoard jobId={siti.jobId} canUpdate permissions={RECRUITER} />);
    await pick("Siti Aisyah");
    moveChosen("interview");
    const prompt = await screen.findByRole("region", { name: "Interview date for Siti Aisyah" });
    fireEvent.change(within(prompt).getByLabelText("Interview date"), { target: { value: "2026-12-15" } });
    expect(within(prompt).getByRole("button", { name: "Add to my calendar" })).toHaveProperty("disabled", true);
  });
});

describe("asksDate", () => {
  const to = (from: Application, step?: string) => ({ app: from, stage: "interview" as const, ...(step ? { step } : {}) });
  it("asks for moves into an interview stage only, never back from an offer", () => {
    expect(asksDate(to(siti), RECRUITER)).toBe(true);
    expect(asksDate(to(app({ stage: "rejected" })), RECRUITER), "reopened at Interview").toBe(true);
    expect(asksDate(to(app({ stage: "interview", step: "1st" }), "2nd"), RECRUITER), "to the next interview round").toBe(true);
    expect(asksDate(to(app({ stage: "interview" })), RECRUITER), "already there").toBe(false);
    expect(asksDate(to(app({ stage: "offer" })), RECRUITER), "back from Offer").toBe(false);
    expect(asksDate({ app: siti, stage: "submitted" }, RECRUITER)).toBe(false);
    expect(asksDate(to(siti), SOURCER)).toBe(false);
  });
  it("titles the interview with the stage, candidate and job, within 100 characters", () => {
    expect(interviewTitle(siti, "2nd Interview")).toBe("2nd Interview: Siti Aisyah, Auditor at Maybank");
    expect(interviewTitle(app({ jobTitle: "x".repeat(120) }), "Interview")).toHaveLength(100);
    const cut = interviewTitle(app({ jobTitle: `${"x".repeat(71)}${"😀".repeat(20)}` }), "Interview");
    expect(Array.from(cut), "whole characters: an emoji is never split").toHaveLength(100);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(cut)).toBe(false);
  });
});

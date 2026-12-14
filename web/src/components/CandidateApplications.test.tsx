import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Application, type Permission, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, testMe } from "../test-utils";
import { CandidateApplications } from "./CandidateApplications";

// The candidate's Jobs tab follows each job's own stages (its template's), as
// the job's board does: its "Move to…" and its stage tag.
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const AUDITOR = "jo_01jbz6w0m0k8q9x2r3s4t5v6w1";
const DEVELOPER = "jo_01jbz6w0m0k8q9x2r3s4t5v6w2";
const app = (over: Partial<Application>): Application => ({
  id: "appl_01jbz6w0m0k8q9x2r3s4t5v6w1", version: 3, jobId: AUDITOR, jobTitle: "Auditor", companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7",
  companyName: "Maybank", candidateId: "cand_01jbz6w0m0k8q9x2r3s4t5v6w1", candidateName: "Siti Aisyah", candidateTitle: "Accountant", candidateAvailability: null,
  stage: "screening", step: "s_screen", category: "screening", reason: null, reasonNote: null, channel: null,
  stageChangedAt: new Date().toISOString(), createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", ...over,
});
const step = (key: string, label: string, stage: Schemas["OpenStage"]): Schemas["StageStep"] => ({ key, label, stage, category: stage });
const jobStages = (jobId: string, templateName: string, steps: Schemas["StageStep"][]): Schemas["JobStages"] => (
  { jobId, version: 1, source: "template", templateId: null, templateName, steps });
// Two jobs, each on its own template: Shortlisted is only the Auditor's.
const STAGES: Record<string, Schemas["JobStages"]> = {
  [AUDITOR]: jobStages(AUDITOR, "Shortlist first", [
    step("s_applied", "Applied", "applied"), step("s_screen", "Screening", "screening"), step("s_short", "Shortlisted", "screening"),
    step("s_sent", "Sent to client", "submitted"), step("s_intv", "Client interview", "interview"), step("s_offer", "Offer", "offer"), step("s_placed", "Placed", "placed"),
  ]),
  [DEVELOPER]: jobStages(DEVELOPER, "Tech hiring", [
    step("t_applied", "Applied", "applied"), step("t_phone", "Phone screen", "screening"), step("t_test", "Tech test", "interview"),
    step("t_panel", "Panel", "interview"), step("t_offer", "Offer", "offer"), step("t_placed", "Placed", "placed"),
  ]),
};
const auditor = app({});
const developer = app({ id: "appl_01jbz6w0m0k8q9x2r3s4t5v6w2", jobId: DEVELOPER, jobTitle: "Developer", step: "t_phone" });
const RECRUITER: Permission[] = ["pipeline:read", "pipeline:update"];

function mockApi(given: Application[]) {
  let apps = given; // as the API has them: a move shows when the list is fetched again
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: { jobId?: string } } }) => {
    if (path === "/v1/me") return Promise.resolve(ok(testMe(RECRUITER)));
    if (path === "/v1/candidates/{candidateId}/applications") return Promise.resolve(ok({ items: apps }));
    if (path === "/v1/jobs/{jobId}/stages") return Promise.resolve(ok(STAGES[init?.params?.path?.jobId ?? ""]));
    return Promise.resolve(ok({ items: [] }));
  }) as never);
  return vi.spyOn(api, "POST").mockImplementation(((_: string, init: { params: { path: { applicationId: string } }; body: Schemas["ApplicationMove"] }) => {
    apps = apps.map((a) => (a.id === init.params.path.applicationId ? { ...a, stage: init.body.stage, step: init.body.step ?? null, version: a.version + 1 } : a));
    return Promise.resolve(ok(apps.find((a) => a.id === init.params.path.applicationId)));
  }) as never);
}

const options = (menu: HTMLElement) => within(menu).getAllByRole("option").map((o) => o.textContent);
const cardOf = (job: string) => screen.getByRole("link", { name: job }).closest(".app-card") as HTMLElement;

describe("the candidate's jobs", () => {
  it("offer each job's own stages, in its order, as the job's board does", async () => {
    mockApi([auditor, developer]);
    renderWithClient(<CandidateApplications candidateId={auditor.candidateId} canUpdate permissions={RECRUITER} />);
    const onAuditor = await screen.findByRole("combobox", { name: "Move Siti Aisyah on Auditor" });
    await waitFor(() => { expect(options(onAuditor)).toContain("Shortlisted"); });
    expect(options(onAuditor)).toEqual(["Move to…", "Applied", "Shortlisted", "Sent to client", "Client interview", "Offer", "Placed",
      "Rejected", "Withdrawn", "Take off this job…"]);
    const onDeveloper = screen.getByRole("combobox", { name: "Move Siti Aisyah on Developer" });
    await waitFor(() => { expect(options(onDeveloper)).toContain("Tech test"); });
    expect(options(onDeveloper)).toEqual(["Move to…", "Applied", "Tech test", "Panel", "Offer", "Placed", "Rejected", "Withdrawn", "Take off this job…"]);
    expect(within(cardOf("Developer")).getByText("Phone screen")).toBeTruthy(); // the stage tag: the job's name for it
  });

  it("moves to the job's own stage, Shortlisted, and tags it so", async () => {
    const post = mockApi([auditor]);
    renderWithClient(<CandidateApplications candidateId={auditor.candidateId} canUpdate permissions={RECRUITER} />);
    const menu = await screen.findByRole("combobox", { name: "Move Siti Aisyah on Auditor" });
    await waitFor(() => { expect(options(menu)).toContain("Shortlisted"); });
    fireEvent.change(menu, { target: { value: "s_short" } });
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(post.mock.calls[0]?.[1]).toMatchObject({ body: { stage: "screening", step: "s_short", version: 3 } });
    expect(await within(cardOf("Auditor")).findByText("Shortlisted")).toHaveProperty("className", "badge screening");
  });

  it("keep the company's names for its stages when a job's stages cannot be read", async () => {
    const cats: Schemas["StageCategories"] = { version: "1", items: [{ key: "screening", label: "First screen", kind: "screening" }] };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path === "/v1/me") return Promise.resolve(ok(testMe(RECRUITER)));
      if (path === "/v1/candidates/{candidateId}/applications") return Promise.resolve(ok({ items: [auditor] }));
      if (path === "/v1/stage-categories") return Promise.resolve(ok(cats));
      if (path === "/v1/jobs/{jobId}/stages") return Promise.resolve(failure("NOT_FOUND", "Job not found.", undefined, 404));
      return Promise.resolve(ok({ items: [] }));
    }) as never);
    renderWithClient(<CandidateApplications candidateId={auditor.candidateId} canUpdate permissions={RECRUITER} />);
    expect(await within(await waitFor(() => cardOf("Auditor"))).findByText("First screen")).toHaveProperty("className", "badge screening");
    const menu = screen.getByRole("combobox", { name: "Move Siti Aisyah on Auditor" });
    expect(options(menu)).toContain("Submitted"); // the standard stages to move to
  });
});

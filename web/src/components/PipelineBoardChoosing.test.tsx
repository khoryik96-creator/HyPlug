import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Application, type Permission } from "../api/client";
import { ok, RECRUITER, renderWithClient, sentBody, testMe } from "../test-utils";
import { PipelineBoard } from "./PipelineBoard";
import { run } from "./usePicking";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
beforeEach(() => { localStorage.setItem("hp.pipelineView", "board"); });

// Choosing several candidates on a job's board and moving them together (1.140.3).
const base: Omit<Application, "id" | "candidateId" | "candidateName"> = {
  version: 3, jobId: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7", jobTitle: "Auditor", companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7",
  companyName: "Maybank", candidateTitle: "Accountant", candidateAvailability: null, reason: null, reasonNote: null, category: null, channel: null,
  stage: "screening", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", stageChangedAt: "",
};
// Longest waiting first: Siti, Aina, Amir, Farid.
const person = (n: number, name: string): Application => ({
  ...base, id: `appl_01jbz6w0m0k8q9x2r3s4t5v6w${String(n)}`, candidateId: `cand_01jbz6w0m0k8q9x2r3s4t5v6w${String(n)}`, candidateName: name,
  stageChangedAt: new Date(Date.now() - (10 - n) * 86_400_000).toISOString(),
});
const [siti, aina, amir, farid] = [person(1, "Siti Aisyah"), person(2, "Aina Yusof"), person(3, "Amir Hamzah"), person(4, "Farid Kamal")] as [Application, Application, Application, Application];
const steps = [
  { key: "screening", label: "Screening", stage: "screening", category: "screening" },
  { key: "shortlisted", label: "Shortlisted", stage: "screening", category: "screening" },
  { key: "submitted", label: "Submitted", stage: "submitted", category: "submitted" },
];

function showBoard(items: Application[], permissions?: Permission[]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/me" ? testMe(RECRUITER) : path === "/v1/jobs/{jobId}/stages" ? { source: "company", steps }
      : path.startsWith("/v1/email-") ? { items: [], fields: [] } : { items: items.map((a) => ({ step: "screening", ...a })) },
  ))) as never);
  const post = vi.spyOn(api, "POST").mockImplementation(((_: string, init: { params: { path: { applicationId: string } } }) =>
    Promise.resolve(ok({ ...siti, id: init.params.path.applicationId, version: 4 }))) as never);
  renderWithClient(<PipelineBoard jobId={base.jobId} canUpdate permissions={permissions} />);
  return post;
}
const cardOf = (name: string) => { const card = screen.getByRole("link", { name }).closest<HTMLElement>(".board-line, .step-row"); if (!card) throw new Error("no card"); return card; };
const isChosen = (name: string) => cardOf(name).classList.contains("picked");
const movedIds = (post: ReturnType<typeof showBoard>) =>
  (post as unknown as { mock: { calls: [string, { params: { path: { applicationId: string } } }][] } }).mock.calls.map((c) => c[1].params.path.applicationId).sort();

describe("choosing and moving several candidates", () => {
  it("offers the client's email and link for the chosen, not an email to each candidate (the owner, 1.182.3)", async () => {
    showBoard([siti, aina], ["pipeline:read", "emails:send"]);
    await screen.findByRole("list", { name: "Shortlisted" });
    fireEvent.click(cardOf("Siti Aisyah"));
    fireEvent.click(cardOf("Aina Yusof"));
    await waitFor(() => { expect(isChosen("Aina Yusof")).toBe(true); });
    expect(await screen.findByRole("button", { name: "Email client about 2 candidates" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Email each candidate separately" })).toBeNull();
  });
  it("moves the chosen ones between two of the job's own steps of one kind (Screening to Shortlisted)", async () => {
    const post = showBoard([siti, aina]);
    await screen.findByRole("list", { name: "Shortlisted" });
    fireEvent.click(cardOf("Siti Aisyah"));
    fireEvent.click(cardOf("Aina Yusof"));
    fireEvent.change(screen.getByRole("combobox", { name: "Move the chosen candidates" }), { target: { value: "shortlisted" } });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 0)).toEqual({ version: 3, stage: "screening", step: "shortlisted" });
    expect(sentBody(post, 1)).toEqual({ version: 3, stage: "screening", step: "shortlisted" });
  });

  it("moves every chosen one when one of them is dragged", async () => {
    const post = showBoard([siti, aina, amir]);
    await screen.findByRole("list", { name: "Shortlisted" });
    fireEvent.click(cardOf("Siti Aisyah"));
    fireEvent.click(cardOf("Aina Yusof"));
    const dataTransfer = { setData: vi.fn(), getData: vi.fn() };
    fireEvent.dragStart(cardOf("Aina Yusof"), { dataTransfer });
    const shortlisted = screen.getByRole("list", { name: "Shortlisted" });
    fireEvent.dragOver(shortlisted, { dataTransfer });
    fireEvent.drop(shortlisted, { dataTransfer });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(movedIds(post)).toEqual([siti.id, aina.id].sort()); // Amir, not chosen, stays
  });

  it("chooses everyone from the last one clicked with Shift-click, and one more with Ctrl-click", async () => {
    showBoard([siti, aina, amir, farid]);
    await screen.findByRole("link", { name: "Farid Kamal" });
    fireEvent.click(cardOf("Siti Aisyah"));
    fireEvent.click(cardOf("Amir Hamzah"), { shiftKey: true });
    expect([isChosen("Siti Aisyah"), isChosen("Aina Yusof"), isChosen("Amir Hamzah"), isChosen("Farid Kamal")]).toEqual([true, true, true, false]);
    fireEvent.click(screen.getByRole("link", { name: "Farid Kamal" }), { ctrlKey: true, detail: 1 }); // on the name too: chosen, not opened
    expect(isChosen("Farid Kamal")).toBe(true);
    expect(window.location.hash).not.toContain(farid.candidateId);
    fireEvent.click(cardOf("Aina Yusof"), { ctrlKey: true });
    expect(isChosen("Aina Yusof"), "Ctrl-click unchooses one").toBe(false);
  });

  it("chooses a run with Shift+Space on a name, as with Shift-click", async () => {
    showBoard([siti, aina, amir, farid]);
    const name = await screen.findByRole("link", { name: "Siti Aisyah" });
    fireEvent.keyDown(name, { key: " " });
    fireEvent.keyDown(screen.getByRole("link", { name: "Amir Hamzah" }), { key: " ", shiftKey: true });
    expect([isChosen("Siti Aisyah"), isChosen("Aina Yusof"), isChosen("Amir Hamzah"), isChosen("Farid Kamal")]).toEqual([true, true, true, false]);
  });

  it("runs in the order the list shows on the All tab, where the job's steps are mixed", async () => {
    localStorage.setItem("hp.pipelineView", "steps");
    // Shown longest waiting first (Siti, Aina, Amir, Farid), across Screening and Shortlisted.
    showBoard([siti, { ...aina, step: "shortlisted" }, amir, { ...farid, step: "shortlisted" }]);
    fireEvent.click(await screen.findByRole("tab", { name: /^All/ }));
    fireEvent.click(cardOf("Siti Aisyah"));
    fireEvent.click(cardOf("Amir Hamzah"), { shiftKey: true });
    expect([isChosen("Siti Aisyah"), isChosen("Aina Yusof"), isChosen("Amir Hamzah"), isChosen("Farid Kamal")]).toEqual([true, true, true, false]);
  });

  it("runs from the top of the column when nothing there was clicked first", () => {
    expect(run([siti, aina, amir], null, aina).map((a) => a.candidateName)).toEqual(["Siti Aisyah", "Aina Yusof"]);
    expect(run([siti, aina, amir], amir.id, aina).map((a) => a.candidateName)).toEqual(["Aina Yusof", "Amir Hamzah"]);
    expect(run([siti, aina], "elsewhere", farid)).toEqual([farid]);
  });
});

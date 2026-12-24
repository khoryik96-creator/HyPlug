// A screening call spoken in any order, or recorded (both sides): sorted
// into the call's boxes, the whole call kept as a sensitive note.
import { cleanup, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Candidate, type Permission } from "../api/client";
import { ok, RECRUITER, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { useCallSavedLine } from "../components/savedCalls";
import { ScreeningCall } from "./ScreeningCall";

// A recorded call, without a browser's sharing: Start hears the call and ends.
const CALL = "So what made you look? No growth since the merger. Expecting RM 9,500.";
const recording = vi.hoisted(() => ({ state: "idle", ended: 0 }));
vi.mock("../components/dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("../components/dictation/useCallRecording")>(),
  canRecordCall: () => true,
  useCallRecording: (onText: (t: string) => void, onDone: (s: number) => void) => ({
    state: recording.state, error: null, seconds: 0, waiting: 0, lost: 0, end: () => { recording.ended += 1; }, clearError: () => undefined,
    start: () => { onText(CALL); onDone(14 * 60); return Promise.resolve(); },
  }),
}));

/** The save button, once enabled (it waits while the call is recorded or sorted). */
async function saveEnabled(): Promise<HTMLButtonElement> {
  const save = await screen.findByRole<HTMLButtonElement>("button", { name: "Save the call" });
  await waitFor(() => { expect(save.disabled).toBe(false); });
  return save;
}

/** What the candidate's page says of the call just saved. */
const savedLine = () => renderHook(() => useCallSavedLine("#/candidates/cand_1")).result.current;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
  recording.state = "idle";
  recording.ended = 0;
});

const CALLER: Permission[] = [...RECRUITER, "notes:create", "notes.sensitive:read"];

function reads(c: Candidate) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/me") return Promise.resolve(ok({ user: { id: "usr_1", email: "aina@agency.test", name: "Aina" }, permissions: [] }));
    if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(c));
    if (path === "/v1/candidates/{candidateId}/documents") return Promise.resolve(ok({ items: [] }));
    return Promise.resolve(ok({ enabled: false, usedTokens: 0, monthlyTokens: 0, usedPercent: 0 }));
  }) as never);
}

const now = new Date();
const today = `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

describe("screening call spoken in any order", () => {
  it("sorts it into the items, the salary notes and the notice period, and saves what was not sorted", async () => {
    const c = testCandidate({ id: "cand_1" });
    reads(c);
    const get = vi.mocked(api.GET);
    const base = get.getMockImplementation();
    get.mockImplementation(((path: string, init?: unknown) => path === "/v1/dictations/sorts/{sortId}"
      ? Promise.resolve(ok({ id: "dso_1", status: "done", other: "Has a cat.", error: null, sections: [
        { key: "rfl", text: "No growth." }, { key: "current_salary", text: "RM 8,200 with 2 months bonus." },
        { key: "expected_salary", text: "RM 9,500." }, { key: "notice_period", text: "1 month." },
      ] }))
      : (base as (p: string, i?: unknown) => Promise<unknown>)(path, init)) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }));
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...CALLER, "dictations:create"]} />);
    fireEvent.change(await screen.findByLabelText("Call notes"), { target: { value: "anything" } });
    expect(screen.queryByText(/is set in Settings/)).toBeNull(); // the call box has no explanations above it
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("RFL").value).toBe("No growth."); }, { timeout: 4000 });
    // Salary talk always goes to Salary notes, never to the breakdown or the expected salary (1.212.2).
    expect(screen.getByLabelText<HTMLTextAreaElement>("Salary notes").value).toBe("CS: RM 8,200 with 2 months bonus.\nES: RM 9,500.");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Current salary breakdown").value).toBe("");
    expect(screen.getByLabelText<HTMLInputElement>("Expected salary").value).toBe("");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("NP: 1 month.\nHas a cat.");
    const sent = (sentBody(post) as { sections: { key: string; label: string }[] }).sections;
    expect(sent.map((x) => x.key)).toEqual(expect.arrayContaining(["rfl", "lf", "current_salary", "expected_salary", "notice_period"]));
    // Any other talk about pay is asked for under ES, so it lands in Salary notes too, not Other notes.
    expect(sent.find((x) => x.key === "expected_salary")?.label).toMatch(/any other talk about pay/);
  });

  it("adds no empty CS or ES line to Salary notes, under what was typed there (1.212.2)", async () => {
    const c = testCandidate({ id: "cand_1" });
    reads(c);
    const get = vi.mocked(api.GET);
    const base = get.getMockImplementation();
    get.mockImplementation(((path: string, init?: unknown) => path === "/v1/dictations/sorts/{sortId}"
      ? Promise.resolve(ok({ id: "dso_1", status: "done", other: "", error: null, sections: [
        { key: "rfl", text: "No growth." }, { key: "current_salary", text: "  " }, { key: "expected_salary", text: "RM 9,500." },
      ] }))
      : (base as (p: string, i?: unknown) => Promise<unknown>)(path, init)) as never);
    vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }));
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...CALLER, "dictations:create"]} />);
    fireEvent.change(await screen.findByLabelText("Salary notes"), { target: { value: "Bonus paid in March." } });
    fireEvent.change(screen.getByLabelText("Call notes"), { target: { value: "anything" } });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("RFL").value).toBe("No growth."); }, { timeout: 4000 });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Salary notes").value).toBe("Bonus paid in March.\nES: RM 9,500.");
  });

  it("keeps a recorded call whole with the call, unless unticked", async () => {
    const c = testCandidate({ id: "cand_1" });
    reads(c);
    const get = vi.mocked(api.GET);
    const base = get.getMockImplementation();
    get.mockImplementation(((path: string, init?: unknown) => path === "/v1/dictations/sorts/{sortId}"
      ? Promise.resolve(ok({ id: "dso_1", status: "done", other: "", error: null, sections: [{ key: "rfl", text: "No growth since the merger." }] }))
      : (base as (p: string, i?: unknown) => Promise<unknown>)(path, init)) as never);
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/dictations/sorts"
      ? { id: "dso_1", status: "sorting", sections: [], other: null, error: null }
      : { candidate: c, noteId: "note_1", transcriptNoteId: "note_2", sourceKept: false, salaryApplied: false,
        call: { id: "scr_1", calledOn: today, calledBy: "usr_1", calledByName: "Aina", noteId: "note_1", salaryRecorded: false, createdAt: "" } }))) as never);
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...CALLER, "dictations:create"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sort into the boxes" }, { timeout: 4000 })); // written in first, sorted when asked
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("RFL").value).toBe("No growth since the merger."); }, { timeout: 4000 });
    expect(screen.getByText(/14-min call sorted/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Record call" }), "offered again after End: more of the same call").toBeTruthy();
    fireEvent.click(await saveEnabled());
    await waitFor(() => { expect(post.mock.calls.some((p) => p[0] === "/v1/candidates/{candidateId}/screening-calls")).toBe(true); });
    const sent = sentBody(post, 1) as Record<string, unknown>; // after the sort
    expect(post.mock.calls[1]?.[0]).toBe("/v1/candidates/{candidateId}/screening-calls");
    expect(sent.transcript).toBe(CALL);
    expect(sent.notes).toBe("RFL: No growth since the merger."); // the call itself is not in the notes
    await waitFor(() => { expect(savedLine()).toBe("Screening call saved, with the notes and the full call (a sensitive note). It is under Activity."); });
  });

  it("does not send the call when unticked", async () => {
    const c = testCandidate({ id: "cand_1" });
    reads(c);
    const get = vi.mocked(api.GET);
    const base = get.getMockImplementation();
    get.mockImplementation(((path: string, init?: unknown) => path === "/v1/dictations/sorts/{sortId}"
      ? Promise.resolve(ok({ id: "dso_1", status: "done", other: "", error: null, sections: [{ key: "rfl", text: "No growth since the merger." }] }))
      : (base as (p: string, i?: unknown) => Promise<unknown>)(path, init)) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }));
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...CALLER, "dictations:create"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Keep the full call" }, { timeout: 4000 }));
    fireEvent.click(await screen.findByRole("button", { name: "Sort into the boxes" }, { timeout: 4000 }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("RFL").value).toBe("No growth since the merger."); }, { timeout: 4000 });
    fireEvent.click(await saveEnabled());
    await waitFor(() => { expect(post.mock.calls.some((p) => p[0] === "/v1/candidates/{candidateId}/screening-calls")).toBe(true); });
    expect(post.mock.calls[1]?.[0]).toBe("/v1/candidates/{candidateId}/screening-calls");
    expect((sentBody(post, 1) as Record<string, unknown>).transcript).toBeUndefined();
  });

  it("does not save while a call is still ending: its words are not notes yet", async () => {
    const c = testCandidate({ id: "cand_1" });
    reads(c);
    const post = vi.spyOn(api, "POST");
    recording.state = "recording";
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...CALLER, "dictations:create"]} />);
    const save = await screen.findByRole("button", { name: "Save the call" });
    fireEvent.click(save);
    expect(await screen.findByText("The call is ending: it then saves by itself.")).toBeTruthy();
    expect(save).toHaveProperty("disabled", true); // once
    fireEvent.submit(screen.getByRole("form", { name: "Screening call" }));
    expect(recording.ended, "ended once").toBe(1);
    expect(post).not.toHaveBeenCalled(); // not until the call has ended (CallSaveEndsRecording.test.tsx)
  });

  it("says plainly when only the full call was kept", async () => {
    const c = testCandidate({ id: "cand_1" });
    reads(c);
    const get = vi.mocked(api.GET);
    const base = get.getMockImplementation();
    get.mockImplementation(((path: string, init?: unknown) => path === "/v1/dictations/sorts/{sortId}"
      ? Promise.resolve(ok({ id: "dso_1", status: "failed", sections: [], other: null, error: "The AI is off." }))
      : (base as (p: string, i?: unknown) => Promise<unknown>)(path, init)) as never);
    vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/dictations/sorts"
      ? { id: "dso_1", status: "sorting", sections: [], other: null, error: null }
      : { candidate: c, noteId: null, transcriptNoteId: "note_2", sourceKept: false, salaryApplied: false,
        call: { id: "scr_1", calledOn: today, calledBy: "usr_1", calledByName: "Aina", noteId: null, salaryRecorded: false, createdAt: "" } }))) as never);
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...CALLER, "dictations:create"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sort into the boxes" }, { timeout: 4000 }));
    await screen.findByRole("button", { name: /Sort the call again/ }, { timeout: 4000 });
    fireEvent.click(await saveEnabled());
    await waitFor(() => { expect(savedLine()).toBe("Screening call saved, with the full call (a sensitive note). It is under Activity."); });
  });

  it("does not offer to keep a call to a role that does not see salaries", async () => {
    const c = testCandidate({ id: "cand_1" });
    reads(c);
    const get = vi.mocked(api.GET);
    const base = get.getMockImplementation();
    get.mockImplementation(((path: string, init?: unknown) => path === "/v1/dictations/sorts/{sortId}"
      ? Promise.resolve(ok({ id: "dso_1", status: "done", other: "", error: null, sections: [{ key: "rfl", text: "No growth since the merger." }] }))
      : (base as (p: string, i?: unknown) => Promise<unknown>)(path, init)) as never);
    vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }));
    const noSalaries = CALLER.filter((p) => p !== "candidates.compensation:read" && p !== "candidates.compensation:update");
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...noSalaries, "dictations:create"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    expect(await screen.findByText(/Not kept: your role cannot save sensitive notes/, {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Keep the full call" })).toBeNull();
  });

  it("does not save while the call is still being sorted", async () => {
    const c = testCandidate({ id: "cand_1" });
    reads(c);
    const get = vi.mocked(api.GET);
    const base = get.getMockImplementation();
    get.mockImplementation(((path: string, init?: unknown) => path === "/v1/dictations/sorts/{sortId}"
      ? Promise.resolve(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }))
      : (base as (p: string, i?: unknown) => Promise<unknown>)(path, init)) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }));
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...CALLER, "dictations:create"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    expect(await screen.findByText("Sort the call into the boxes first (or empty the call notes: the full call is kept).", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save the call" }).disabled, "not saved before it is sorted").toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    expect(await screen.findByText("Sorting… save when done.")).toBeTruthy();
    const sorting = screen.getAllByRole<HTMLButtonElement>("button", { name: "Sorting the call…" });
    expect(sorting.map((b) => b.disabled), "both Saves, off, say so").toEqual([true, true]);
    fireEvent.submit(screen.getByRole("form", { name: "Screening call" }));
    expect(post.mock.calls.some((p) => p[0] === "/v1/candidates/{candidateId}/screening-calls")).toBe(false);
  });
});

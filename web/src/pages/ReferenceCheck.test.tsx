import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { A_SAVE_KEY, ok, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { CandidateCall, ReferenceCheck } from "./ReferenceCheck";

// Who may keep a whole call: sensitive notes, and salaries (the salary talk is in it).
const KEEPER: Permission[] = ["notes:create", "dictations:create", "notes.sensitive:read", "candidates.compensation:read"];

// A recorded call, without a browser's sharing: Start hears one minute and ends.
vi.mock("../components/dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("../components/dictation/useCallRecording")>(),
  canRecordCall: () => true,
  useCallRecording: (onText: (t: string) => void, onDone: (s: number) => void) => ({
    state: "idle", error: null, seconds: 0, waiting: 0, lost: 0, end: () => undefined, clearError: () => undefined,
    start: () => { onText("Hi, I'm calling about Aina. Would you rehire her? Yes, without a doubt."); onDone(130); return Promise.resolve(); },
  }),
}));

/** What was sent to path (the call's options' body). */
function bodyFor(post: { mock: { calls: unknown[][] } }, path: string): unknown {
  const call = post.mock.calls.find((c) => c[0] === path);
  return (call?.[1] as { body?: unknown } | undefined)?.body;
}

/** The save button, once enabled (it waits while the call is recorded or sorted). */
async function saveEnabled(name: string): Promise<HTMLButtonElement> {
  const save = await screen.findByRole<HTMLButtonElement>("button", { name }); // "Sorting the call…" meanwhile
  await waitFor(() => { expect(save.disabled).toBe(false); });
  return save;
}

afterEach(() => {
  window.location.hash = "";
  cleanup();
  vi.restoreAllMocks();
});

describe("reference check", () => {
  it("asks the company's questions and saves the answers as a reference check note", async () => {
    const c = testCandidate();
    const settings = testFieldSettings() as unknown as { lists: { name: string; options: unknown[] }[] };
    settings.lists.push({ name: "reference_check", label: "Reference check", kind: "open", options: [
      { key: "referee", label: "Referee", hidden: false, builtIn: true },
      { key: "rehire", label: "Would you rehire them?", hidden: false, builtIn: true },
      { key: "old", label: "Hidden question", hidden: true, builtIn: false },
    ] } as never);
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? settings : c))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    renderWithClient(<ReferenceCheck candidateId={c.id} permissions={["notes:create"]} />);
    fireEvent.change(await screen.findByLabelText("Referee"), { target: { value: "Ahmad, Finance Manager at Contoh" } });
    fireEvent.change(screen.getByLabelText("Would you rehire them?"), { target: { value: "Yes, without a doubt" } });
    expect(screen.queryByLabelText("Hidden question")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save the reference check" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ saveKey: A_SAVE_KEY,
      subjectType: "candidate", subjectId: c.id, kind: "reference", sensitive: false,
      body: "Referee: Ahmad, Finance Manager at Contoh\nWould you rehire them?: Yes, without a doubt",
    });
    await waitFor(() => { expect(window.location.hash, "back to the candidate's profile").toBe(`#/candidates/${c.id}`); });
  });

  it("sorts a call spoken in any order into its questions, and keeps what could not be sorted", async () => {
    const c = testCandidate();
    const settings = testFieldSettings() as unknown as { lists: { name: string; options: unknown[] }[] };
    settings.lists.push({ name: "reference_check", label: "Reference check", kind: "open", options: [
      { key: "referee", label: "Referee", hidden: false, builtIn: true },
      { key: "rehire", label: "Would you rehire them?", hidden: false, builtIn: true },
    ] } as never);
    let sortAnswer: unknown = { id: "dso_1", status: "done", sections: [
      { key: "rehire", text: "Yes, would rehire." }, { key: "referee", text: "Ahmad, her manager for 3 years." },
    ], other: "Calls back Friday.", error: null };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/settings/fields" ? settings : path === "/v1/dictations/sorts/{sortId}" ? sortAnswer : c,
    ))) as never);
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/dictations/sorts" ? { id: "dso_1", status: "sorting", sections: [], other: null, error: null } : { id: "note_1" },
    ))) as never);
    renderWithClient(<ReferenceCheck candidateId={c.id} permissions={["notes:create", "dictations:create"]} />);
    const spoken = await screen.findByLabelText("Call notes");
    expect(screen.queryByText(/is set in Settings/)).toBeNull(); // the call box has no explanations above it
    fireEvent.change(spoken, { target: { value: "Yes, would rehire. Ahmad, her manager for 3 years. Calls back Friday." } });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Referee").value).toBe("Ahmad, her manager for 3 years."); }, { timeout: 4000 });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Would you rehire them?").value).toBe("Yes, would rehire.");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Calls back Friday.");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Call notes").value).toBe("");
    expect(bodyFor(post, "/v1/dictations/sorts")).toEqual({ text: "Yes, would rehire. Ahmad, her manager for 3 years. Calls back Friday.",
      sections: [{ key: "referee", label: "Referee" }, { key: "rehire", label: "Would you rehire them?" }], kind: "notes" });

    // A sort that fails leaves the call as spoken, and it is saved with the other notes.
    sortAnswer = { id: "dso_1", status: "failed", sections: [], other: null, error: "The AI did not keep every number in the notes." };
    fireEvent.change(screen.getByLabelText("Call notes"), { target: { value: "Notice 2 months." } });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    expect((await screen.findByRole("alert", {}, { timeout: 4000 })).textContent).toContain("did not keep every number");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Call notes").value).toBe("Notice 2 months.");
    await saveEnabled("Save the reference check");
    fireEvent.click(screen.getByRole("button", { name: "Save the reference check" }));
    await waitFor(() => { expect(post.mock.calls.some((call) => call[0] === "/v1/notes")).toBe(true); });
    expect((bodyFor(post, "/v1/notes") as { body: string }).body).toBe("Referee: Ahmad, her manager for 3 years.\nWould you rehire them?: Yes, would rehire.\n\nNotice 2 months.\nCalls back Friday.");
  });

  it("keeps a recorded call whole, beside the reference check, as a sensitive note", async () => {
    const c = testCandidate();
    const settings = testFieldSettings() as unknown as { lists: { name: string; options: unknown[] }[] };
    settings.lists.push({ name: "reference_check", label: "Reference check", kind: "open", options: [
      { key: "rehire", label: "Would you rehire them?", hidden: false, builtIn: true },
    ] } as never);
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/settings/fields" ? settings
        : path === "/v1/dictations/sorts/{sortId}" ? { id: "dso_1", status: "done", sections: [{ key: "rehire", text: "Yes, without a doubt." }], other: "", error: null }
          : c,
    ))) as never);
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/dictations/sorts" ? { id: "dso_1", status: "sorting", sections: [], other: null, error: null } : { id: "note_1" },
    ))) as never);
    renderWithClient(<ReferenceCheck candidateId={c.id} permissions={KEEPER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sort into the boxes" }, { timeout: 4000 })); // written in first, sorted when asked
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Would you rehire them?").value).toBe("Yes, without a doubt."); }, { timeout: 4000 });
    const call = "Hi, I'm calling about Aina. Would you rehire her? Yes, without a doubt.";
    expect(bodyFor(post, "/v1/dictations/sorts")).toEqual({ text: call, sections: [{ key: "rehire", label: "Would you rehire them?" }], kind: "call" });
    expect(screen.getByText(/Full call · 2 min/)).toBeTruthy();
    expect(screen.getByText(/2-min call sorted/)).toBeTruthy();
    fireEvent.click(await saveEnabled("Save the reference check"));
    await waitFor(() => { expect(post.mock.calls.some((p) => p[0] === "/v1/notes")).toBe(true); });
    expect(bodyFor(post, "/v1/notes")).toEqual({ saveKey: A_SAVE_KEY,
      subjectType: "candidate", subjectId: c.id, kind: "reference", sensitive: false,
      body: "Would you rehire them?: Yes, without a doubt.", transcript: call,
    });
    await waitFor(() => { expect(window.location.hash).toBe(`#/candidates/${c.id}`); }); // saved: back to the candidate
  });

  it("saves a kept call on its own when nothing could be sorted from it", async () => {
    const c = testCandidate();
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/settings/fields" ? testFieldSettings()
        : path === "/v1/dictations/sorts/{sortId}" ? { id: "dso_1", status: "failed", sections: [], other: null, error: "The AI is off." }
          : c,
    ))) as never);
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/dictations/sorts" ? { id: "dso_1", status: "sorting", sections: [], other: null, error: null } : { id: "note_1" },
    ))) as never);
    renderWithClient(<ReferenceCheck candidateId={c.id} permissions={KEEPER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sort into the boxes" }, { timeout: 4000 }));
    await screen.findByRole("button", { name: /Sort the call again/ }, { timeout: 4000 });
    fireEvent.click(await saveEnabled("Save the reference check")); // once the sort has ended
    await waitFor(() => { expect(post.mock.calls.some((p) => p[0] === "/v1/notes")).toBe(true); });
    expect(bodyFor(post, "/v1/notes")).toMatchObject({ kind: "reference", body: "Reference call: the whole call is kept as a sensitive note.",
      transcript: "Hi, I'm calling about Aina. Would you rehire her? Yes, without a doubt." });
  });

  it("says an internal interview, not a call, is kept whole (review of 1.145.0)", async () => {
    const c = testCandidate();
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/settings/fields" ? testFieldSettings()
        : path === "/v1/candidates/{candidateId}/documents" ? { items: [] }
          : path === "/v1/dictations/sorts/{sortId}" ? { id: "dso_1", status: "failed", sections: [], other: null, error: "The AI is off." }
            : c,
    ))) as never);
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/dictations/sorts" ? { id: "dso_1", status: "sorting", sections: [], other: null, error: null } : { id: "note_1" },
    ))) as never);
    renderWithClient(<CandidateCall candidateId={c.id} type="interview" permissions={KEEPER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sort into the boxes" }, { timeout: 4000 }));
    await screen.findByRole("button", { name: /Sort the call again/ }, { timeout: 4000 });
    fireEvent.click(await saveEnabled("Save the internal interview"));
    await waitFor(() => { expect(post.mock.calls.some((p) => p[0] === "/v1/notes")).toBe(true); });
    expect(bodyFor(post, "/v1/notes")).toMatchObject({ kind: "internal_interview", body: "Internal interview: the whole interview is kept as a sensitive note." });
  });

  it("has no spoken-call box for those who may not dictate", async () => {
    const c = testCandidate();
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : c))) as never);
    renderWithClient(<ReferenceCheck candidateId={c.id} permissions={["notes:create"]} />);
    expect(await screen.findByLabelText("Other notes")).toBeTruthy();
    expect(screen.queryByLabelText("Call notes")).toBeNull();
  });
});

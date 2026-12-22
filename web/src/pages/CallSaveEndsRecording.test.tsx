// Save pressed while a call is still recorded (1.126.0): the recording bar is
// brought into view with End lit red; once ended, the call is saved in that
// one note, its words kept whole (a sensitive note) without being sorted; no
// second note for the call.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { A_SAVE_KEY, ok, RECRUITER, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { CandidateCall } from "./ReferenceCheck";
import { ScreeningCall } from "./ScreeningCall";

const WORDS = "Still keen on the bank role. Expects RM 9k now.";
const MORE = "Can start in March. Wants RM 10k."; // a second recording's words
let recordings = 0;

// A recorded call, without a browser's sharing: Start hears its words; End finishes it.
vi.mock("../components/dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("../components/dictation/useCallRecording")>(),
  canRecordCall: () => true,
  useCallRecording: (onText: (t: string) => void, onDone: (s: number) => void) => {
    const [state, setState] = useState<"idle" | "recording">("idle");
    return {
      state, error: null, seconds: 0, waiting: 0, lost: 0, clearError: () => undefined, stopWaiting: () => undefined,
      start: () => { setState("recording"); onText(recordings++ === 0 ? WORDS : MORE); return Promise.resolve(); },
      end: () => { setState("idle"); onDone(95); },
    };
  },
}));

afterEach(() => { window.location.hash = ""; cleanup(); vi.restoreAllMocks(); recordings = 0; });

const KEEPER: Permission[] = ["notes:create", "dictations:create", "notes.sensitive:read", "candidates.compensation:read"];

function serve() {
  const candidate = testCandidate({ fullName: "Nurul Huda" });
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : candidate))) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
  return { candidate, post };
}

/** Save pressed while recording: End lit red and ready (nothing saved yet); then End pressed. */
async function endWhenAsked(post: { mock: { calls: unknown[][] } }) {
  const end = await screen.findByRole("button", { name: "End" });
  expect(end.closest(".recording-bar")?.className).toContain("call-out");
  expect(document.activeElement, "End ready to press").toBe(end);
  expect(screen.getByText("End the call to save it")).toBeTruthy();
  expect(post.mock.calls.length, "nothing saved before the call ends").toBe(0);
  fireEvent.click(end);
}

it("brings up End, lit red, when Save is pressed while recording, then saves the call in that one note, unsorted", async () => {
  const { candidate, post } = serve();
  renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={KEEPER} />);
  fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
  fireEvent.change(screen.getByLabelText("Next steps"), { target: { value: "Call back on Monday" } });
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save the update call" });
  expect(save.disabled, "Save works while the call is recorded").toBe(false);
  fireEvent.click(save);
  await endWhenAsked(post);

  await waitFor(() => { expect(window.location.hash).toBe(`#/candidates/${candidate.id}`); });
  const notes = post.mock.calls.filter((c) => c[0] === "/v1/notes");
  expect(notes, "one note, not one more for the call").toHaveLength(1);
  expect((notes[0]?.[1] as { body: unknown } | undefined)?.body).toEqual({ saveKey: A_SAVE_KEY,
    subjectType: "candidate", subjectId: candidate.id, kind: "update_call", sensitive: false,
    body: "Next steps: Call back on Monday", transcript: WORDS, // the salary talk only in the whole call, a sensitive note
  });
  expect(post.mock.calls.some((c) => c[0] === "/v1/dictations/sorts"), "not sorted").toBe(false);
});

it("records again after End, and Save pressed during the second recording saves both in the one note, unsorted", async () => {
  const { candidate, post } = serve();
  renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={KEEPER} />);
  fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
  fireEvent.click(await screen.findByRole("button", { name: "End" }));
  expect(await screen.findByText(/call is in the call notes/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Record call" })); // back after End: the call went on, or dropped
  expect(screen.getByLabelText<HTMLTextAreaElement>("Call notes").value).toBe(`${WORDS} ${MORE}`);
  fireEvent.change(screen.getByLabelText("Next steps"), { target: { value: "Call back on Monday" } });
  fireEvent.click(screen.getByRole("button", { name: "Save the update call" }));
  await endWhenAsked(post);
  await waitFor(() => { expect(window.location.hash).toBe(`#/candidates/${candidate.id}`); });
  const notes = post.mock.calls.filter((c) => c[0] === "/v1/notes");
  expect(notes).toHaveLength(1);
  expect((notes[0]?.[1] as { body: unknown } | undefined)?.body).toEqual({ saveKey: A_SAVE_KEY,
    subjectType: "candidate", subjectId: candidate.id, kind: "update_call", sensitive: false,
    body: "Next steps: Call back on Monday", transcript: `${WORDS}\n\n${MORE}`, // both recordings, in order, only in the whole call
  });
});

it("does not save the ended call for someone who may not keep a whole call (its words are sorted first, as before)", async () => {
  const { candidate, post } = serve();
  renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create", "dictations:create"]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
  fireEvent.click(screen.getByRole("button", { name: "Save the update call" }));
  // Told plainly that it will not save by itself (review of 1.126.0).
  expect(await screen.findByText("End the call above, then sort it into the boxes and save.")).toBeTruthy();
  const end = await screen.findByRole("button", { name: "End" });
  expect(screen.getByText("End the call, then sort it")).toBeTruthy();
  fireEvent.click(end);
  expect(await screen.findByText(/Sort the call into the boxes first/)).toBeTruthy();
  expect(post.mock.calls.some((c) => c[0] === "/v1/notes")).toBe(false);
});

it("does the same on a screening call: Save asks for End, then saves with the whole call kept", async () => {
  const c = testCandidate({ id: "cand_1" });
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings()
      : path === "/v1/me" ? { user: { id: "usr_1", email: "aina@agency.test", name: "Aina" }, permissions: [] }
      : path === "/v1/candidates/{candidateId}/documents" ? { items: [] }
      : path === "/v1/candidates/{candidateId}" ? c
      : { enabled: false, usedTokens: 0, monthlyTokens: 0, usedPercent: 0 },
  ))) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ candidate: c, noteId: null, transcriptNoteId: "note_2", sourceKept: false, salaryApplied: false,
    call: { id: "scr_1", calledOn: "2026-12-04", calledBy: "usr_1", calledByName: "Aina", noteId: null, salaryRecorded: false, createdAt: "" } }));
  renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...RECRUITER, "notes:create", "notes.sensitive:read", "dictations:create"]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
  fireEvent.click(screen.getByRole("button", { name: "Save the call" }));
  await endWhenAsked(post);
  await waitFor(() => { expect(post.mock.calls.some((p) => p[0] === "/v1/candidates/{candidateId}/screening-calls")).toBe(true); });
  expect(post.mock.calls).toHaveLength(1); // not sorted first
  const sent = sentBody(post) as Record<string, unknown>;
  expect(sent.transcript).toBe(WORDS);
  expect(sent.notes ?? "", "the call's words are not in the notes").not.toContain("RM 9k");
});

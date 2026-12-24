// Save pressed while a call is still recorded (1.261.12): the one press ends
// the recording, then the call is saved in that one note, its words kept
// whole (a sensitive note) without being sorted. Not kept whole, they are
// sorted first, by themselves; what stops the save is said, in view.
import { cleanup, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { NOTHING_HEARD, ROUGH } from "../components/dictation/CallTranscript";
import { useCallSavedLine } from "../components/savedCalls";
import { A_SAVE_KEY, ok, RECRUITER, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { CandidateCall } from "./ReferenceCheck";
import { ScreeningCall } from "./ScreeningCall";

const WORDS = "Still keen on the bank role. Expects RM 9k now.";
const MORE = "Can start in March. Wants RM 10k."; // a second recording's words
const NOW = { recordings: 0, ended: 0, silent: false, lost: 0 };
const now = { ...NOW };

// A recorded call, without a browser's sharing: Start hears its words; End (pressed, or by Save) finishes it.
vi.mock("../components/dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("../components/dictation/useCallRecording")>(),
  canRecordCall: () => true,
  useCallRecording: (onText: (t: string) => void, onDone: (s: number, lost: number) => void) => {
    const [state, setState] = useState<"idle" | "recording">("idle");
    return {
      state, error: null, seconds: 0, left: 0, lost: 0, clearError: () => undefined, stopWaiting: () => undefined,
      start: () => { setState("recording"); if (!now.silent) onText(now.recordings++ === 0 ? WORDS : MORE); return Promise.resolve(); },
      end: () => { now.ended += 1; setState("idle"); onDone(95, now.lost); },
    };
  },
}));

const shown = vi.fn(); // what was brought into view
afterEach(() => {
  window.location.hash = "";
  cleanup();
  vi.restoreAllMocks();
  Object.assign(now, NOW);
  shown.mockClear();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

const NOT_KEPT: Permission[] = ["notes:create", "dictations:create"];
const KEEPER: Permission[] = [...NOT_KEPT, "notes.sensitive:read", "candidates.compensation:read"];
const SORTS = "/v1/dictations/sorts", NOTES = "/v1/notes";
const candidate = testCandidate({ fullName: "Dana Lim" });
const PROFILE = `#/candidates/${candidate.id}`;

/** The server, and how it sorts a call. */
function serve(sorted: object = { status: "done", sections: [{ key: "next_steps", text: "Starts in March." }], other: "Keen on the bank role." }) {
  Element.prototype.scrollIntoView = function scrolled(this: Element) { shown(this.textContent); };
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings()
    : path === "/v1/dictations/sorts/{sortId}" ? { id: "dso_1", sections: [], other: null, error: null, ...sorted } : candidate))) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
  const notes = () => post.mock.calls.filter((c) => c[0] === NOTES).map((c) => (c[1] as unknown as { body: Record<string, unknown> }).body);
  return { post, notes, sorts: () => post.mock.calls.filter((c) => c[0] === SORTS) };
}
const updateCall = (permissions = KEEPER) => <CandidateCall candidateId={candidate.id} type="update" permissions={permissions} />;
const press = (name: string) => { fireEvent.click(screen.getByRole("button", { name })); };
const record = async () => { fireEvent.click(await screen.findByRole("button", { name: "Record call" })); };
const type = (box: string, value: string) => { fireEvent.change(screen.getByLabelText(box), { target: { value } }); };
const onProfile = () => waitFor(() => { expect(window.location.hash).toBe(PROFILE); }, { timeout: 4000 });
const line = () => renderHook(() => useCallSavedLine(PROFILE)).result.current;
const NOTE = { saveKey: A_SAVE_KEY, subjectType: "candidate", subjectId: candidate.id, kind: "update_call", sensitive: false };

it("ends the recording at one press of Save and saves the call in that one note, unsorted", async () => {
  const { notes, sorts } = serve();
  renderWithClient(updateCall());
  await record();
  type("Next steps", "Call back on Monday");
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save the update call" });
  expect(save.disabled, "Save works while the call is recorded").toBe(false);
  // Both buttons say what they do now.
  expect([save.title, screen.getByRole("button", { name: "Save" }).title]).toEqual(Array(2).fill("Ends the recording and saves the call"));
  expect(save.parentElement?.textContent).toBe("Save the update callEnds the recording and saves the call");
  fireEvent.click(save);
  expect(screen.queryByRole("button", { name: "End" }), "nothing else to press").toBeNull();
  await onProfile();
  expect(now.ended).toBe(1);
  expect(notes(), "one note, not one more for the call").toEqual([{ ...NOTE,
    body: "Next steps: Call back on Monday", transcript: WORDS, // the salary talk only in the whole call, a sensitive note
  }]);
  expect(sorts(), "not sorted").toHaveLength(0);
  expect(line()).toBe("Update call saved, with the full call (a sensitive note). It is under Activity.");
});

it("records again after End, and one press of Save during the second recording saves both in the one note, unsorted", async () => {
  const { notes } = serve();
  renderWithClient(updateCall());
  await record();
  press("End");
  expect(await screen.findByText(/call is in the call notes/), "End alone only ends: its words wait").toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save the update call" }).disabled).toBe(true);
  await record(); // back after End: the call went on, or dropped
  expect(screen.getByLabelText<HTMLTextAreaElement>("Call notes").value).toBe(`${WORDS} ${MORE}`);
  type("Next steps", "Call back on Monday");
  press("Save the update call");
  await onProfile();
  expect(notes()).toEqual([{ ...NOTE, body: "Next steps: Call back on Monday",
    transcript: `${WORDS}\n\n${MORE}`, // both recordings, in order, only in the whole call
  }]);
});

it("ends it once, and saves it once, in React's double run of effects", async () => {
  const { notes } = serve();
  renderWithClient(<StrictMode>{updateCall()}</StrictMode>);
  await record();
  press("Save");
  await onProfile();
  expect(now.ended).toBe(1);
  expect(notes()).toHaveLength(1);
});

it("does the same on a screening call", async () => {
  serve();
  const c = testCandidate({ id: "cand_1" });
  vi.mocked(api.GET).mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings()
      : path === "/v1/me" ? { user: { id: "usr_1", email: "aina@agency.test", name: "Aina" }, permissions: [] }
      : path === "/v1/candidates/{candidateId}/documents" ? { items: [] }
      : path === "/v1/candidates/{candidateId}" ? c
      : { enabled: false, usedTokens: 0, monthlyTokens: 0, usedPercent: 0 },
  ))) as never);
  const post = vi.mocked(api.POST).mockResolvedValue(ok({ candidate: c, noteId: null, transcriptNoteId: "note_2", sourceKept: false, salaryApplied: false,
    call: { id: "scr_1", calledOn: "2026-12-04", calledBy: "usr_1", calledByName: "Aina", noteId: null, salaryRecorded: false, createdAt: "" } }));
  now.lost = 2;
  renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...RECRUITER, "notes:create", "notes.sensitive:read", "dictations:create"]} />);
  await record();
  press("Save the call");
  await waitFor(() => { expect(window.location.hash).toBe("#/candidates/cand_1"); });
  expect(post.mock.calls.map((p) => p[0]), "saved once, not sorted first").toEqual(["/v1/candidates/{candidateId}/screening-calls"]);
  const sent = sentBody(post) as Record<string, unknown>;
  expect(sent.transcript).toBe(WORDS);
  expect(sent.notes ?? "", "the call's words are not in the notes").not.toContain("RM 9k");
  expect(renderHook(() => useCallSavedLine("#/candidates/cand_1")).result.current, "what could not be written is said there")
    .toBe("Screening call saved, with the full call (a sensitive note). It is under Activity. 2 parts of the recording could not be written down.");
});

it("says on the profile how many parts could not be written, of all its recordings", async () => {
  serve();
  renderWithClient(updateCall());
  now.lost = 1;
  await record();
  press("End");
  await record();
  press("Save");
  await onProfile();
  expect(line()).toBe("Update call saved, with the full call (a sensitive note). It is under Activity. 2 parts of the recording could not be written down.");
});

describe("the whole call not kept", () => {
  it("by a role that may not: sorted into the boxes, then saved, all by itself", async () => {
    const { notes, sorts } = serve();
    renderWithClient(updateCall(NOT_KEPT));
    await record();
    press("Save the update call");
    expect(await screen.findByText("The call is being sorted into the boxes: it then saves by itself.")).toBeTruthy();
    await onProfile();
    expect(sorts()).toHaveLength(1);
    expect(notes()).toEqual([{ ...NOTE, body: "Next steps: Starts in March.\n\nKeen on the bank role." }]);
    expect(line()).toBe("Update call saved. It is under Activity.");
  });

  it("because Keep the full call is unticked: the same, for the recording after it", async () => {
    const { notes } = serve();
    renderWithClient(updateCall());
    await record();
    press("End");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Keep the full call" }));
    await record();
    press("Save");
    await onProfile();
    expect(notes()).toEqual([{ ...NOTE, body: "Next steps: Starts in March.\n\nKeen on the bank role." }]);
  });

  it("with typed notes still being sorted: the call after them, then saved", async () => {
    const sorted = { status: "sorting", sections: [{ key: "next_steps", text: "Starts in March." }], other: "" };
    const { notes, sorts } = serve(sorted);
    renderWithClient(updateCall(NOT_KEPT));
    fireEvent.change(await screen.findByLabelText("Call notes"), { target: { value: "Lives in Ipoh." } });
    press("Sort into the boxes");
    await record();
    press("Save");
    await new Promise((r) => { setTimeout(r, 1200); });
    expect(sorts(), "one sort at a time").toHaveLength(1);
    sorted.status = "done";
    await onProfile();
    expect(sorts()).toHaveLength(2);
    expect(sentBody({ mock: { calls: sorts() } }, 1)).toMatchObject({ text: WORDS, kind: "call" });
    expect(notes()).toHaveLength(1);
  }, 10000);

  it.each([
    ["roughly", { status: "done", rough: true, sections: [{ key: "next_steps", text: "Can start in March." }], other: "" }, ROUGH, "Next steps: Can start in March."],
    ["not at all", { status: "failed", error: "The AI is off." }, "The AI is off.", "Next steps: Call back on Monday"],
  ])("sorted %s: stays on the page and says why, in view; Save works again", async (_how, sorted, why, body) => {
    const { notes } = serve(sorted);
    renderWithClient(updateCall(NOT_KEPT));
    await record();
    if (body.includes("Monday")) type("Next steps", "Call back on Monday");
    press("Save the update call");
    await waitFor(() => { expect(shown).toHaveBeenLastCalledWith(`Not saved yet. ${why}`); }, { timeout: 4000 });
    expect(screen.getByText(`Not saved yet. ${why}`).getAttribute("role")).toMatch(/^(alert|status)$/);
    expect(notes()).toHaveLength(0);
    expect(window.location.hash).toBe("");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Call notes").value, "never left among the notes unsorted").toBe("");
    press("Save the update call");
    await onProfile();
    expect(notes()).toEqual([{ ...NOTE, body }]);
  });
});

it("nothing heard: stays, all that was typed kept, says so in view; a second press saves it", async () => {
  const { notes, post } = serve();
  now.silent = true;
  renderWithClient(updateCall());
  await record();
  type("Next steps", "Call back on Monday");
  press("Save the update call"); // the button at the very end
  await waitFor(() => { expect(shown).toHaveBeenLastCalledWith(`Not saved yet. ${NOTHING_HEARD}`); });
  expect(screen.getByRole("alert").textContent).toBe(`Not saved yet. ${NOTHING_HEARD}`);
  expect(post).not.toHaveBeenCalled();
  expect(screen.getByLabelText<HTMLTextAreaElement>("Next steps").value).toBe("Call back on Monday");
  press("Save the update call");
  await onProfile();
  expect(notes()).toEqual([{ ...NOTE, body: "Next steps: Call back on Monday" }]);
});

it("none of its parts written: says that, not to check the sound", async () => {
  serve();
  Object.assign(now, { silent: true, lost: 1 });
  renderWithClient(updateCall());
  await record();
  press("Save the update call");
  expect((await screen.findByRole("alert")).textContent).toBe("Not saved yet. Nothing of the call was written in. 1 part of the recording could not be written down.");
});

// A call's Save at its top too (1.222.0): it saves just as the button at the
// end does, on a screening call and on the calls written up in sections, and
// while the call is still recorded it lights End first.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { failure, ok, RECRUITER, renderWithClient, testCandidate, testFieldSettings } from "../test-utils";
import { CandidateCall } from "./ReferenceCheck";
import { ScreeningCall } from "./ScreeningCall";

const WORDS = "Keen on the logistics role, can start in March.";

vi.mock("../components/dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("../components/dictation/useCallRecording")>(),
  canRecordCall: () => true,
  useCallRecording: (onText: (t: string) => void, onDone: (s: number) => void) => {
    const [state, setState] = useState<"idle" | "recording">("idle");
    return {
      state, error: null, seconds: 0, waiting: 0, lost: 0, clearError: () => undefined, stopWaiting: () => undefined,
      start: () => { setState("recording"); onText(WORDS); return Promise.resolve(); },
      end: () => { setState("idle"); onDone(60); },
    };
  },
}));

afterEach(() => { window.location.hash = ""; cleanup(); vi.restoreAllMocks(); });

const KEEPER: Permission[] = ["notes:create", "dictations:create", "notes.sensitive:read"];

describe("Save at the top of a call", () => {
  it("saves an update call as the button at the end does, and waits as it does while nothing is written", async () => {
    const candidate = testCandidate({ fullName: "Dana Lim" });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : candidate))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={KEEPER} />);
    const top = await screen.findByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(top.dataset.tip, "its tip names it in full").toBe("Save the update call");
    expect(top.disabled, "nothing written yet").toBe(true);
    fireEvent.change(screen.getByLabelText("Next steps"), { target: { value: "Call back on Monday" } });
    expect(top.disabled).toBe(false);
    fireEvent.click(top);
    await waitFor(() => { expect(window.location.hash).toBe(`#/candidates/${candidate.id}?tab=activity`); });
    const notes = post.mock.calls.filter((c) => c[0] === "/v1/notes");
    expect(notes, "one note").toHaveLength(1);
    expect((notes[0]?.[1] as { body: { body: string } } | undefined)?.body.body).toBe("Next steps: Call back on Monday");
  });

  it("brings a failed save's reason into view, as the top Save is far from the end of the form", async () => {
    const candidate = testCandidate({ fullName: "Dana Lim" });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : candidate))) as never);
    vi.spyOn(api, "POST").mockResolvedValue(failure("INTERNAL", "The note could not be saved."));
    const shown = vi.fn();
    Element.prototype.scrollIntoView = shown;
    try {
      renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={KEEPER} />);
      fireEvent.change(await screen.findByLabelText("Next steps"), { target: { value: "Call back on Monday" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await screen.findByText("The note could not be saved.");
      await waitFor(() => { expect(shown).toHaveBeenCalled(); });
      expect((shown.mock.contexts.at(-1) as Element).textContent, "scrolled to the reason").toContain("The note could not be saved.");
      expect(window.location.hash, "stays on the call").toBe("");
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("on a screening call sits beside its title, and pressed while recording lights End, then saves the call", async () => {
    const c = testCandidate({ id: "cand_1", fullName: "Arif Rahman" });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/settings/fields" ? testFieldSettings()
        : path === "/v1/me" ? { user: { id: "usr_1", email: "mei@agency.test", name: "Mei" }, permissions: [] }
        : path === "/v1/candidates/{candidateId}/documents" ? { items: [] }
        : path === "/v1/candidates/{candidateId}" ? c
        : { enabled: false, usedTokens: 0, monthlyTokens: 0, usedPercent: 0 },
    ))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ candidate: c, noteId: null, transcriptNoteId: "note_2", sourceKept: false, salaryApplied: false,
      call: { id: "scr_1", calledOn: "2026-12-18", calledBy: "usr_1", calledByName: "Mei", noteId: null, salaryRecorded: false, createdAt: "" } }));
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={[...RECRUITER, "notes:create", "notes.sensitive:read", "dictations:create"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    const top = screen.getByRole("button", { name: "Save" });
    expect(top.closest(".call-save-top")?.querySelector("h3")?.textContent, "beside the call's title").toBe("Screening call");
    fireEvent.click(top);
    const end = await screen.findByRole("button", { name: "End" });
    expect(end.closest(".recording-bar")?.className).toContain("call-out");
    expect(post.mock.calls, "nothing saved before the call ends").toHaveLength(0);
    fireEvent.click(end);
    await waitFor(() => { expect(post.mock.calls.some((p) => p[0] === "/v1/candidates/{candidateId}/screening-calls")).toBe(true); });
  });
});

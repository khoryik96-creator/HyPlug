// A candidate's recorded call read in Notes and activity with its parts as small tabs (the owner's ask, 24 Dec
// 2026): its full call under it, not a row of its own; a call with only a salary as a row of its own.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Note } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { Timeline } from "./Timeline";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const subjectId = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7";
const note: Note = {
  id: "note_01jbz6w0m0k8q9x2r3s4t5v6w7", subjectType: "candidate", subjectId, kind: "screening", body: "Strong IFRS.",
  sensitive: false, authorId: "usr_01jbz6w0m0k8q9x2r3s4t5v6w7", authorName: "Aina", createdAt: "2026-11-02T09:00:00Z", mentions: [], attendees: [], version: 1,
};

function mockReads(hiddenSensitive = 0, notes: Note[] = [note], calls: unknown[] = []) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/notes" ? ok({ items: notes, hiddenSensitive })
      : path === "/v1/candidates/{candidateId}/screening-calls" ? ok({ items: calls })
        : ok({ items: [] }))) as never);
}

describe("a recorded call's tabs", () => {
  it("keeps a call's full call under the call's note, as its Full call tab, not as a row of its own (the owner's ask, 24 Dec 2026)", async () => {
    const screening = { ...note, id: "note_scr", body: "Reason For Leaving: wants regional scope\nLooking For: logistics", createdAt: "2026-12-24T03:51:00Z" };
    const words = `Okay so tell me why you are looking. ${"We talked about the weekend and the traffic. ".repeat(12)}Relocation to Penang is fine.`;
    const full: Note = { ...note, id: "note_full", kind: "transcript", sensitive: true, body: words, createdAt: "2026-12-24T03:51:01Z" };
    const salarySnapshot = { currentSalary: null, expectedSalary: { min: "15000", max: null, currency: "MYR", period: "month" }, salaryNotes: "Okay to consider" };
    const calls = [{ id: "scl_9", calledOn: "2026-12-24", calledBy: "usr_1", calledByName: "Aina", noteId: "note_scr", transcriptNoteId: "note_full",
      salaryRecorded: true, createdAt: "2026-12-24T03:51:00Z", salarySnapshot }];
    mockReads(0, [full, screening], calls);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId}
      permissions={["notes:read", "notes.sensitive:read", "candidates:read", "candidates.compensation:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    await within(reader).findByRole("tab", { name: "Full call 🔒" });
    expect(within(reader).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Summary", "Salary details", "Full call 🔒"]);
    expect(within(reader).getByRole("tab", { selected: true }).textContent).toBe("Summary");
    const list = screen.getByRole("list", { name: "Notes and changes" });
    const rows = within(list).getAllByRole("button");
    expect(rows).toHaveLength(1); // the call; its full call is under it
    expect(rows[0]?.textContent).toContain("+ full call");
    expect(within(list).queryByText(/^Full call/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Calls/ }).textContent).toBe("Calls1");
    fireEvent.click(within(reader).getByRole("tab", { name: "Full call 🔒" }));
    expect(within(reader).getByRole("tabpanel").textContent).toContain("The whole call, as recorded");
    // The arrow keys move between the tabs.
    fireEvent.keyDown(within(reader).getByRole("tablist"), { key: "ArrowLeft" });
    expect(within(reader).getByRole("tab", { selected: true }).textContent).toBe("Salary details");
    expect(within(reader).getByRole("tabpanel").textContent).toContain("Okay to consider");
    // Searching for words only the full call has finds the call, read on its Full call tab, the fold open.
    fireEvent.change(screen.getByLabelText("Search notes"), { target: { value: "penang" } });
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    const found = screen.getByRole("article", { name: "Note" });
    expect(within(found).getByRole("tab", { selected: true }).textContent).toBe("Full call 🔒");
    expect(within(found).getByRole("tabpanel").textContent).toContain("Relocation to Penang is fine.");
  });

  it("opens a link to a full call on the call it is under, at its Full call tab", async () => {
    const hash = window.location.hash;
    window.location.hash = `#/candidates/${subjectId}?note=note_full`;
    try {
      const screening = { ...note, id: "note_scr", body: "Reason For Leaving: growth" };
      const full: Note = { ...note, id: "note_full", kind: "transcript", sensitive: true, body: "Hello, is this a good time?" };
      const other = { ...note, id: "note_other", kind: "general" as const, body: "Sent the JD.", createdAt: "2026-12-30T09:00:00Z" };
      mockReads(0, [other, full, screening], [{ id: "scl_9", calledOn: "2026-11-02", calledBy: "usr_1", calledByName: "Aina", noteId: "note_scr",
        transcriptNoteId: "note_full", salaryRecorded: false, createdAt: "2026-11-02T09:00:00Z" }]);
      renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes.sensitive:read"]} />);
      const tab = await screen.findByRole("tab", { name: "Full call 🔒" });
      expect(tab.getAttribute("aria-selected")).toBe("true");
      expect(screen.getByRole("tabpanel").textContent).toContain("Hello, is this a good time?");
      const marked = screen.getByRole("list", { name: "Notes and changes" }).querySelector(".linked");
      expect(marked?.textContent).toContain("growth"); // the call's row is the one marked
    } finally { window.location.hash = hash; }
  });

  it("keeps a call that has only a salary given on it as a row of its own, for who sees salaries", async () => {
    mockReads(0, [], [{ id: "scl_salary", kind: "update_call", calledOn: "2026-11-08", calledBy: "usr_1", calledByName: "Aina Musa", noteId: null, salaryRecorded: true,
      createdAt: "2026-11-08T10:00:00Z", salarySnapshot: { currentSalary: null, expectedSalary: null, salaryNotes: "Recorded salary discussion" } }]);
    const view = renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "candidates:read", "candidates.compensation:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(reader.textContent).toMatch(/Update call.*by Aina Musa.*Call on Sunday 8 November 2026.*No notes were written on this call.*Salary updated.*Recorded salary discussion/);
    expect(within(screen.getByRole("list", { name: "Notes and changes" })).getByRole("button").textContent).toContain("Salary updated");
    view.rerender(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "candidates:read"]} />);
    expect(screen.queryByText("Recorded salary discussion")).toBeNull();
  });

});

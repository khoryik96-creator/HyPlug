// A recorded call's AI summary beside a formatted CV being edited (1.245.0).
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Note, type Permission, type Schemas } from "../../api/client";
import { ok, renderWithClient, testMe } from "../../test-utils";
import { CallNotesAside } from "./CallNotesAside";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const note = (id: string, kind: Note["kind"], body: string, at: string, more: Partial<Note> = {}): Note => ({
  id, subjectType: "candidate", subjectId: "cand_1", kind, body, sensitive: false, authorId: "usr_1", authorName: "Dana Lim", createdAt: at, mentions: [], attendees: [], version: 1, ...more,
});
const done = (sections: Schemas["CallSummary"]["sections"]): Schemas["CallSummary"] => ({ status: "done", sections });
// The whole call as recorded, with the salary talk in it: never shown beside the CV.
const RECORDED = "Arif: What are you on now?\nDana: RM 9,000 a month, and I want 11k.\nArif: And your notice?\nDana: One month.";

function serve(items: Note[], permissions: Permission[] = []) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { hiddenSensitive: 0, items }
      : path === "/v1/me" ? testMe(permissions)
        : path === "/v1/call-summaries/{noteId}" ? { status: "writing", sections: [] }
          : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: [] } : {},
  ))) as never);
}

it("shows a recorded call's AI summary among the calls, newest first, under All and under Call summary, never the call itself", async () => {
  serve([
    note("note_3", "update_call", "Next steps: Second interview on Monday", "2026-12-03T09:00:00Z"),
    note("note_2", "transcript", RECORDED, "2026-12-02T09:00:00Z", { authorName: "Arif Rahman", sensitive: true, summary: done([
      { heading: "situation", points: ["Finance manager at a logistics firm for four years"] },
      { heading: "availability", points: ["One month's notice"] },
    ]) }),
    note("note_1", "screening", "RFL: No growth since the merger", "2026-12-01T09:00:00Z"),
  ]);
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  const aside = await screen.findByRole("complementary", { name: "Call notes" });
  const calls = await within(aside).findAllByRole("article");
  expect(calls.map((c) => c.querySelector("strong")?.textContent)).toEqual(["Update call", "AI summary 🔒", "Screening"]);
  const summary = calls[1] as HTMLElement;
  expect(summary.querySelector("header")?.textContent).toContain("Arif Rahman"); // its date and who made it, as the others
  expect(within(summary).getByRole("heading", { name: "Situation" })).toBeTruthy();
  expect(within(summary).getByRole("heading", { name: "Notice / availability" })).toBeTruthy();
  expect(within(summary).getByText("Finance manager at a logistics firm for four years")).toBeTruthy();
  expect(aside.textContent).not.toContain("RM 9,000"); // the whole call (and its salary) is not shown
  expect(aside.textContent).not.toContain("Set one up");

  fireEvent.click(within(aside).getByRole("radio", { name: "Call summary" }));
  const only = within(aside).getAllByRole("article");
  expect(only).toHaveLength(1);
  expect(only[0]?.getAttribute("aria-label")).toMatch(/^AI summary, /);
  fireEvent.click(within(aside).getByRole("radio", { name: "All" }));
  expect(within(aside).getAllByRole("article")).toHaveLength(3);
});

it("says a recorded call has no summary yet, with Summarize for a role that may write notes; one with no AI provider is left out", async () => {
  serve([
    note("note_2", "transcript", RECORDED, "2026-12-02T09:00:00Z", { summary: { status: "none", sections: [] } }),
    note("note_1", "transcript", RECORDED, "2026-11-02T09:00:00Z", { summary: { status: "ai_off", sections: [] } }),
  ], ["notes:read", "notes:create"]);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ status: "writing", sections: [] }));
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  const aside = await screen.findByRole("complementary", { name: "Call notes" });
  const calls = await within(aside).findAllByRole("article");
  expect(calls).toHaveLength(1);
  expect(within(aside).getByText(/No summary yet/)).toBeTruthy();
  fireEvent.click(await within(aside).findByRole("button", { name: "Summarize" }));
  await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/call-summaries/{noteId}", { params: { path: { noteId: "note_2" } } }); });
  expect(await within(aside).findByText("The AI is writing the summary…")).toBeTruthy();
});

it("offers no Summarize to a role that may not write notes", async () => {
  serve([note("note_2", "transcript", RECORDED, "2026-12-02T09:00:00Z", { summary: { status: "none", sections: [] } })], ["notes:read"]);
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  expect(await screen.findByText(/No summary yet/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Summarize" })).toBeNull();
});

it("shows the summary's words as plain text, never markup", async () => {
  serve([note("note_2", "transcript", RECORDED, "2026-12-02T09:00:00Z", { summary: done([
    { heading: "concerns", points: ['<img src="x" onerror="alert(1)"><b>Long commute</b>'] },
  ]) })]);
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  const call = await screen.findByRole("article");
  expect(within(call).getByText('<img src="x" onerror="alert(1)"><b>Long commute</b>')).toBeTruthy();
  expect(call.querySelector("img")).toBeNull();
  expect(call.querySelector("b")).toBeNull();
});

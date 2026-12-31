import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Note } from "../api/client";
import { ok, renderWithClient, testMe } from "../test-utils";
import { heldOn, LastScreeningCall, lastScreening } from "./LastScreeningCall";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const note = (id: string, kind: Note["kind"], body: string, at: string): Note => ({
  id, subjectType: "candidate", subjectId: "cand_1", kind, body, sensitive: false, authorId: "usr_1", authorName: "Aina Rahman", createdAt: at, mentions: [], attendees: [], version: 1,
});

const serve = (notes: Note[], later: object[] = []) => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
  path === "/v1/notes" ? { hiddenSensitive: 0, items: notes }
    : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: [...later, { id: "scl_2", kind: "screening", calledOn: "2026-12-02", calledBy: "usr_1", calledByName: "Aina",
      noteId: "note_2", salaryRecorded: true, createdAt: "2026-12-02T09:00:00Z",
      salarySnapshot: { currentSalary: { amount: "8500", currency: "MYR", period: "month" }, expectedSalary: null, salaryNotes: null } }] }
      : {},
))) as never);

it("shows the last screening call beside an update call, with the salary given on it (1.133.6)", async () => {
  serve([
    note("note_3", "update_call", "Next steps: Monday", "2026-12-03T09:00:00Z"),
    note("note_2", "screening", "RFL: Contract role\nLF: Regional finance", "2026-12-02T09:00:00Z"),
    note("note_1", "screening", "RFL: An older call", "2026-11-20T09:00:00Z"),
  ]);
  renderWithClient(<LastScreeningCall candidateId="cand_1" permissions={["notes:read", "candidates.compensation:read"]} />);
  const last = await screen.findByText("Last screening call");
  const box = last.closest("details") as HTMLDetailsElement;
  expect(box.open).toBe(true);
  expect(within(box).getByText("Contract role")).toBeTruthy();
  expect(within(box).queryByText("An older call")).toBeNull(); // the last one only
  expect(await within(box).findByText("RM 8,500 / month")).toBeTruthy();
  expect(within(box).queryByText(/Salary updated since/)).toBeNull();
});

it("highlights who is tagged in it (1.307.1)", async () => {
  serve([{ ...note("note_2", "screening", "RFL: Ask @Ben Lee first", "2026-12-02T09:00:00Z"), mentions: [{ id: "usr_2", name: "Ben Lee" }] }]);
  renderWithClient(<LastScreeningCall candidateId="cand_1" permissions={["notes:read"]} />);
  expect((await screen.findByText("@Ben Lee")).tagName).toBe("MARK");
});

it("says when a later update call changed the salary, so its own is not taken for the one now (1.257.0)", async () => {
  const update = { id: "scl_3", kind: "update_call", calledOn: "2026-12-04", calledBy: "usr_2", calledByName: "Hafiz", noteId: "note_3", createdAt: "2026-12-04T09:00:00Z",
    salarySnapshot: { currentSalary: null, expectedSalary: { min: "11000", max: null, currency: "MYR", period: "month" } } };
  const notes = [note("note_2", "screening", "RFL: Contract role", "2026-12-02T09:00:00Z")];
  serve(notes, [{ ...update, salaryRecorded: true }]);
  renderWithClient(<LastScreeningCall candidateId="cand_1" permissions={["notes:read", "candidates.compensation:read"]} />);
  expect(await screen.findByText("Salary updated since, on the update call of 4 Dec 2026 by Hafiz.")).toBeTruthy();
  cleanup();
  serve(notes, [{ ...update, salaryRecorded: false }]); // a call without a salary, or an older one's kept off the profile
  renderWithClient(<LastScreeningCall candidateId="cand_1" permissions={["notes:read", "candidates.compensation:read"]} />);
  expect(await screen.findByText("RM 8,500 / month")).toBeTruthy();
  expect(screen.queryByText(/Salary updated since/)).toBeNull();
});

it("shows nothing without a screening call, or to a role that may not read notes", async () => {
  const get = serve([note("note_3", "update_call", "Next steps: Monday", "2026-12-03T09:00:00Z")]);
  renderWithClient(<LastScreeningCall candidateId="cand_1" permissions={["notes:read"]} />);
  await vi.waitFor(() => { expect(get.mock.calls.some((c) => c[0] === "/v1/notes")).toBe(true); });
  expect(screen.queryByText("Last screening call")).toBeNull();
  cleanup();
  get.mockClear();
  renderWithClient(<LastScreeningCall candidateId="cand_1" permissions={[]} />);
  expect(screen.queryByText("Last screening call")).toBeNull();
  expect(get.mock.calls.some((c) => c[0] === "/v1/notes")).toBe(false); // not even asked for
});

it("is the call held last: a call logged later for an earlier day is not (review of 1.133.6)", () => {
  const today = note("note_b", "screening", "RFL: This morning", "2026-12-05T02:00:00Z");
  const backdated = note("note_c", "screening", "Call on 4 Dec 2026 by Aina Rahman\n\nRFL: Yesterday's, logged late", "2026-12-05T09:00:00Z");
  expect(heldOn(backdated)).toBe("2026-12-04");
  expect(lastScreening([backdated, today])?.id).toBe("note_b");
});

it("says who made the call and when, not who logged it later (review of 1.136.0)", async () => {
  serve([note("note_2", "screening", "Call on 8 Nov 2026 by Hafiz\n\nRFL: Contract role", "2026-11-09T09:00:00Z")]);
  renderWithClient(<LastScreeningCall candidateId="cand_1" permissions={["notes:read"]} />);
  const summary = (await screen.findByText("Last screening call")).closest("summary") as HTMLElement;
  expect(summary.textContent).toContain("8 Nov 2026 · Hafiz");
  expect(summary.textContent).not.toContain("Aina Rahman");
});

it("counts a call written on the day it was held as the agency's day, not UTC's (review of 1.136.0)", async () => {
  // Kuala Lumpur, 07:30 on 5 Dec: still 4 Dec in UTC. Hafiz's call of 4 Dec, logged that afternoon, is the older one.
  const early = note("note_early", "screening", "RFL: This morning's call", "2026-12-04T23:30:00Z");
  const backdated = note("note_late", "screening", "Call on 4 Dec 2026 by Hafiz\n\nRFL: Yesterday's call", "2026-12-05T07:00:00Z");
  expect(heldOn(early, "Asia/Kuala_Lumpur")).toBe("2026-12-05");
  expect(lastScreening([backdated, early], "Asia/Kuala_Lumpur")?.id).toBe("note_early");
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/me" ? testMe(["notes:read"]) : path === "/v1/notes" ? { hiddenSensitive: 0, items: [backdated, early] } : { items: [] },
  ))) as never);
  renderWithClient(<LastScreeningCall candidateId="cand_1" permissions={["notes:read"]} />);
  const box = (await screen.findByText("Last screening call")).closest("details") as HTMLElement;
  await within(box).findByText("This morning's call"); // the agency's day, from its time zone
  expect(within(box).queryByText("Yesterday's call")).toBeNull();
});

it("asks for the calls' salaries only for a role that sees salaries, and says when sensitive notes are hidden", async () => {
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { hiddenSensitive: 1, items: [note("note_2", "screening", "RFL: Contract role", "2026-12-02T09:00:00Z")] } : { items: [] },
  ))) as never);
  renderWithClient(<LastScreeningCall candidateId="cand_1" permissions={["notes:read"]} />);
  expect(await screen.findByText("Last screening call")).toBeTruthy();
  expect(screen.getByText(/a later screening call may be among them/)).toBeTruthy();
  expect(get.mock.calls.some((c) => c[0] === "/v1/candidates/{candidateId}/screening-calls")).toBe(false); // no salary view counted
});

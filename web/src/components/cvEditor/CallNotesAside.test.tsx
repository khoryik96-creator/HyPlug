import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Note, type Permission } from "../../api/client";
import { ok, renderWithClient, testMe } from "../../test-utils";
import { CallNotesAside, CallNotesToggle, useCallNotesShown } from "./CallNotesAside";

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

const note = (id: string, kind: Note["kind"], body: string, at: string): Note => ({
  id, subjectType: "candidate", subjectId: "cand_1", kind, body, sensitive: false, authorId: "usr_1", authorName: "Aina Rahman", createdAt: at, mentions: [], attendees: [], version: 1,
});

it("shows the candidate's call notes beside the CV, newest first, one kind at a time if asked (1.129.0)", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ hiddenSensitive: 0, items: [
    note("note_3", "update_call", "Interviews and offers elsewhere: Final round at a bank", "2026-12-03T09:00:00Z"),
    note("note_2", "general", "Sent the CV to the client", "2026-12-02T09:00:00Z"),
    note("note_1", "screening", "RFL: No growth since the merger\nLF: Regional finance role", "2026-12-01T09:00:00Z"),
  ] }));
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  const aside = await screen.findByRole("complementary", { name: "Call notes" });
  const calls = await within(aside).findAllByRole("article");
  expect(calls.map((c) => c.querySelector("strong")?.textContent)).toEqual(["Update call", "Screening"]); // not a general note
  expect(within(calls[1] as HTMLElement).getByText("No growth since the merger")).toBeTruthy(); // as question and answer
  fireEvent.click(within(aside).getByRole("radio", { name: "Screening" }));
  expect(within(aside).getAllByRole("article")).toHaveLength(1);
});

it("shows what colleagues replied under a call's note, to read only (1.305.0)", async () => {
  const reply = { id: "nrep_1", body: "She told me the same in October", authorId: "usr_2", authorName: "Ben Tan", createdAt: "2026-12-02T09:00:00Z", mentions: [], version: 1 };
  vi.spyOn(api, "GET").mockResolvedValue(ok({ hiddenSensitive: 0, items: [
    { ...note("note_2", "screening", "RFL: No growth since the merger", "2026-12-01T09:00:00Z"), replies: [reply] }, note("note_1", "screening", "RFL: Contract role", "2026-11-01T09:00:00Z")] }));
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  const [first, second] = await screen.findAllByRole("article");
  const said = within(first as HTMLElement).getByRole("list", { name: "Replies" });
  expect(said.textContent).toContain("Ben Tan");
  expect(said.textContent).toContain("She told me the same in October");
  expect(within(said).queryAllByRole("button")).toEqual([]);
  expect(within(second as HTMLElement).queryByRole("list", { name: "Replies" })).toBeNull();
});

it("lays out a reference check as it does a call, all of it, whoever is tagged highlighted (1.307.1)", async () => {
  const long = "She was with us for four years and never missed a close. ".repeat(8).trim();
  vi.spyOn(api, "GET").mockResolvedValue(ok({ hiddenSensitive: 0, items: [
    { ...note("note_1", "reference", `Strengths: - Calm at month end\n- Ask @Ben Tan about March\n\n${long}`, "2026-12-01T09:00:00Z"), mentions: [{ id: "usr_2", name: "Ben Tan" }] }] }));
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  const card = await screen.findByRole("article");
  expect(within(card).getAllByRole("heading").map((h) => h.textContent)).toEqual(["Strengths", "Other notes"]);
  expect(within(card).getAllByRole("listitem").map((p) => p.textContent)).toEqual(["Calm at month end", "Ask @Ben Tan about March", long]);
  expect(within(card).getByText("@Ben Tan").tagName).toBe("MARK");
});

it("shows an internal interview among the call notes, and on its own if asked (1.145.0)", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ hiddenSensitive: 0, items: [
    note("note_2", "internal_interview", "Motivation: Wants a regional role", "2026-12-02T09:00:00Z"),
    note("note_1", "screening", "RFL: No growth since the merger", "2026-12-01T09:00:00Z"),
  ] }));
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  const aside = await screen.findByRole("complementary", { name: "Call notes" });
  expect((await within(aside).findAllByRole("article")).map((c) => c.querySelector("strong")?.textContent)).toEqual(["Internal interview", "Screening"]);
  fireEvent.click(within(aside).getByRole("radio", { name: "Internal interview" }));
  expect(within(aside).getAllByRole("article")).toHaveLength(1);
  expect(within(aside).getByText("Wants a regional role")).toBeTruthy();
});

it("shows salary and notice now at the top, and the salary given on each screening call (1.133.5)", async () => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { hiddenSensitive: 0, items: [note("note_1", "screening", "RFL: Contract role", "2026-12-01T09:00:00Z")] }
      : path === "/v1/candidates/{candidateId}" ? {
        id: "cand_1", restrictedFields: [], noticePeriod: { value: 1, unit: "month" },
        compensation: { version: 1, updatedAt: "2026-12-01T09:00:00Z", salaryNotes: "Prefers fixed pay",
          currentSalary: { amount: "9000", currency: "MYR", period: "month", description: "RM 9,000, 1 month bonus", breakdown: "RM9,000 + 1 month of performance bonus" },
          expectedSalary: { min: "11000", max: null, currency: "MYR", period: "month", description: "around 11k" } } }
        : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: [{ id: "scl_1", kind: "screening", calledOn: "2026-12-01", calledBy: "usr_1", calledByName: "Aina",
          noteId: "note_1", salaryRecorded: true, createdAt: "2026-12-01T09:00:00Z",
          salarySnapshot: { currentSalary: { amount: "8500", currency: "MYR", period: "month" }, expectedSalary: null, salaryNotes: null } }] }
          : {},
  ))) as never);
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  const now = await screen.findByRole("region", { name: "Salary and notice" });
  expect(within(now).getByText("1 month")).toBeTruthy();
  expect(within(now).getByText("RM9,000 + 1 month of performance bonus")).toBeTruthy(); // the breakdown, written one way
  expect(within(now).getByText(/RM 11,000/)).toBeTruthy();
  expect(within(now).getByText("Prefers fixed pay")).toBeTruthy();
  const call = await screen.findByRole("article");
  expect(await within(call).findByText("RM 8,500 / month")).toBeTruthy(); // what was said on that call
});

it("says who made a call and when, not who logged it later (review of 1.136.0)", async () => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { hiddenSensitive: 0, items: [note("note_1", "screening", "Call on 8 Nov 2026 by Hafiz\n\nRFL: Contract role", "2026-11-09T09:00:00Z")] }
      : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: [] } : {},
  ))) as never);
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  const call = await screen.findByRole("article", { name: "Screening, 8 Nov 2026" });
  expect(call.querySelector("header")?.textContent).toBe("Screening8 Nov 2026 · Hafiz");
});

it("asks for the calls' salaries only while a call that may have one is shown: each answer with one counts as a salary view (review of 1.136.0)", async () => {
  let items = [note("note_3", "reference", "Strengths: Calm", "2026-12-03T09:00:00Z")];
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { hiddenSensitive: 1, items } : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: [] } : {},
  ))) as never);
  const asked = () => get.mock.calls.some((c) => c[0] === "/v1/candidates/{candidateId}/screening-calls");
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  await screen.findByRole("article");
  expect(asked(), "no such call shown (none, or hidden for this role)").toBe(false);
  cleanup();
  items = [...items, note("note_1", "screening", "RFL: Contract role", "2026-12-01T09:00:00Z")];
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  await screen.findByText("Contract role");
  await waitFor(() => { expect(asked()).toBe(true); });
});

it("shows the salary given on an update call under it, one without having none (1.257.0)", async () => {
  const call = (id: string, noteId: string, salarySnapshot: object | null) => ({ id, kind: "update_call", calledOn: "2026-12-03", calledBy: "usr_1", calledByName: "Aina", noteId, salaryRecorded: !!salarySnapshot, createdAt: "2026-12-03T09:00:00Z", ...(salarySnapshot ? { salarySnapshot } : {}) });
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { hiddenSensitive: 0, items: [note("note_2", "update_call", "Next steps: Monday", "2026-12-03T09:00:00Z"), note("note_1", "update_call", "Next steps: Friday", "2026-12-01T09:00:00Z")] }
      : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: [call("scl_2", "note_2", { currentSalary: null, expectedSalary: { min: "11000", max: null, currency: "MYR", period: "month" }, salaryNotes: null }), call("scl_1", "note_1", null)] } : {},
  ))) as never);
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  expect(await screen.findByText("RM 11,000 / month")).toBeTruthy();
  const [latest, before] = screen.getAllByRole("article");
  expect(latest?.textContent).toContain("RM 11,000 / month");
  expect(before?.textContent).not.toMatch(/salary/i);
  const asked = (get.mock.calls as unknown[][]).find((c) => c[0] === "/v1/candidates/{candidateId}/screening-calls")?.[1];
  expect(asked, "their update calls too").toMatchObject({ params: { query: { includeUpdateCalls: true } } });
});

it("asks for the calls' salaries once, however often the calls shown are switched (second review of 1.136.0)", async () => {
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { hiddenSensitive: 0, items: [
      note("note_3", "update_call", "Next steps: Monday", "2026-12-03T09:00:00Z"),
      note("note_1", "screening", "RFL: Contract role", "2026-12-01T09:00:00Z"),
    ] }
      : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: [{ id: "scl_1", kind: "screening", calledOn: "2026-12-01", calledBy: "usr_1", calledByName: "Aina",
        noteId: "note_1", salaryRecorded: true, createdAt: "2026-12-01T09:00:00Z",
        salarySnapshot: { currentSalary: { amount: "8500", currency: "MYR", period: "month" }, expectedSalary: null, salaryNotes: null } }] }
        : {},
  ))) as never);
  const asks = () => get.mock.calls.filter((c) => c[0] === "/v1/candidates/{candidateId}/screening-calls").length;
  renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  const aside = await screen.findByRole("complementary", { name: "Call notes" });
  expect(await within(aside).findByText("RM 8,500 / month")).toBeTruthy();
  for (const k of ["Update call", "All", "Update call", "Screening", "Update call", "All"]) {
    fireEvent.click(within(aside).getByRole("radio", { name: k }));
    await new Promise((r) => setTimeout(r, 0)); // let a refetch, if any, be sent
  }
  expect(await within(aside).findByText("RM 8,500 / month")).toBeTruthy();
  expect(asks(), "each answer with a salary is counted as one more salary view").toBe(1);
});

it("does not carry the salaries asked for over to another candidate with no such call shown", async () => {
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { subjectId?: string } } }) => Promise.resolve(ok(
    path === "/v1/notes" ? { hiddenSensitive: 0, items: init?.params?.query?.subjectId === "cand_1"
      ? [note("note_1", "screening", "RFL: Contract role", "2026-12-01T09:00:00Z")]
      : [{ ...note("note_9", "reference", "Strengths: Prompt", "2026-12-04T09:00:00Z"), subjectId: "cand_2" }] }
      : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: [] } : {},
  ))) as never);
  const askedFor = () => get.mock.calls.filter((c) => c[0] === "/v1/candidates/{candidateId}/screening-calls")
    .map((c) => (c[1] as { params: { path: { candidateId: string } } }).params.path.candidateId);
  const { rerender } = renderWithClient(<CallNotesAside candidateId="cand_1" cvId="doc_1" />);
  await screen.findByText("Contract role");
  await waitFor(() => { expect(askedFor()).toEqual(["cand_1"]); });
  rerender(<CallNotesAside candidateId="cand_2" cvId="doc_2" />);
  await screen.findByText(/Prompt/);
  await new Promise((r) => setTimeout(r, 0));
  expect(askedFor()).toEqual(["cand_1"]);
});

function Toggle() {
  const [shown, set, canRead] = useCallNotesShown();
  return <>{canRead && <CallNotesToggle shown={shown} onToggle={set} />}{shown && <p>Notes here</p>}</>;
}
const asMe = (permissions: Permission[]) => vi.spyOn(api, "GET").mockResolvedValue(ok(testMe(permissions)));

it("hides and shows the call notes, remembered in this browser", async () => {
  asMe(["notes:read"]);
  renderWithClient(<Toggle />);
  expect(await screen.findByText("Notes here")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide call notes" }));
  expect(screen.queryByText("Notes here")).toBeNull();
  cleanup();
  renderWithClient(<Toggle />);
  expect(await screen.findByRole("button", { name: "Call notes" })).toBeTruthy();
});

it("offers no call notes to a role that may not read notes (review of 1.129.0)", async () => {
  const get = asMe([]);
  renderWithClient(<Toggle />);
  await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/me"); });
  expect(screen.queryByText("Notes here")).toBeNull();
  expect(screen.queryByRole("button", { name: /call notes/i })).toBeNull();
});

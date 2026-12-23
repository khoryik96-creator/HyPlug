// What the tests of a candidate's update call share (1.257.0): a made-up
// candidate, the server's answers, and what a recruiter does on the form.
import { fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { expect, vi } from "vitest";

import { api, type Candidate, type Permission } from "../api/client";
import { useCallSavedLine } from "../components/savedCalls";
import { ok, RECRUITER, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { CandidateCall } from "./ReferenceCheck";

export const CALLER: Permission[] = [...RECRUITER, "notes:create", "notes.sensitive:read"];
export const PAY = { version: 5, updatedAt: "2026-11-01T00:00:00Z", salaryNotes: "Bonus paid in March",
  currentSalary: { amount: "8500", currency: "MYR", period: "month" as const, description: "8,200 + 300 car allowance" },
  expectedSalary: { min: "9500", max: null, currency: "MYR", period: "month" as const } };
export const dana = testCandidate({ id: "cand_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Dana Lim", firstName: "Dana", lastName: "Lim", noticePeriod: { value: 1, unit: "month" }, compensation: PAY });
export const DANA = `#/candidates/${dana.id}`;
export const SAVE = "/v1/candidates/{candidateId}/screening-calls";

/** The server: them, the company's settings, and the salary worked out from its first number ("11k" is 11,000). */
export function serve(candidate: Candidate, answer: () => unknown = () => saved()) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings()
      : path === "/v1/me" ? { user: { id: "usr_1", email: "aina@agency.test", name: "Aina" }, permissions: [] }
        : path === "/v1/candidates/{candidateId}" ? candidate
          : path === "/v1/dictations/sorts/{sortId}" ? { id: "dso_1", status: "done", other: "Has a cat.", error: null, sections: [
            { key: "next_steps", text: "Call on Friday." }, { key: "current_salary", text: "RM 9,000 since July." }, { key: "expected_salary", text: "Wants a car." }, { key: "notice_period", text: "Two weeks." }] }
            : { items: [], enabled: false, usedTokens: 0, monthlyTokens: 0, usedPercent: 0 },
  ))) as never);
  const read = (t: string) => { const m = /([\d,]+)(k?)/.exec(t); return m?.[1] ? `${String(Number(m[1].replaceAll(",", "")) * (m[2] ? 1000 : 1))}.00` : null; };
  const wants = (current: string, expected: string) => { const p = /(\d+)%/.exec(expected)?.[1]; return p ? (Number(read(current)) * (1 + Number(p) / 100)).toFixed(2) : read(expected); };
  return vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { current: string; expected: string } }) => Promise.resolve(
    path === "/v1/salary-calculations" ? ok({ base: read(init.body.current) ?? "0", allowances: "0", bonus: "0", monthly: read(init.body.current) ?? "0", annualMonths: 12, hasCurrent: read(init.body.current) !== null,
      reviewRequired: false, ...(wants(init.body.current, init.body.expected) ? { expectedMin: wants(init.body.current, init.body.expected) } : {}), warnings: [], excluded: [], currentPeriod: "month", expectedPeriod: "month" })
      : path === "/v1/dictations/sorts" ? ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null })
        : answer(),
  )) as never);
}
export const saved = (salaryApplied = true) => ok({ candidate: { ...dana, version: 4 }, noteId: "note_1", transcriptNoteId: null, sourceKept: false, salaryApplied,
  call: { id: "scl_1", kind: "update_call", calledOn: "2026-12-23", calledBy: "usr_1", calledByName: "Aina", noteId: "note_1", salaryRecorded: salaryApplied, createdAt: "2026-12-23T00:00:00Z" } });
/** Someone else changes them: what the server answers from now on. */
export function changeThem(theirs: Candidate) {
  const reads = vi.mocked(api.GET).getMockImplementation() as unknown as (path: string) => Promise<unknown>;
  vi.mocked(api.GET).mockImplementation(((path: string) => (path === "/v1/candidates/{candidateId}" ? Promise.resolve(ok(theirs)) : reads(path))) as never);
}
/** The calls saved, whatever else was asked of the server. */
export const sent = (post: { mock: { calls: unknown[][] } }) => post.mock.calls.filter((c) => c[0] !== "/v1/salary-calculations" && c[0] !== "/v1/dictations/sorts");
export const bodyOf = (post: { mock: { calls: unknown[][] } }, n = 0) => sentBody({ mock: { calls: sent(post) } }, n);

export async function openForm(candidate = dana, permissions = CALLER) {
  renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={permissions} />);
  return screen.findByRole("form", { name: "Update call" });
}
export const choose = (form: HTMLElement, name: string) => { fireEvent.click(within(within(form).getByRole("radiogroup", { name: "Notice period" })).getByRole("radio", { name })); };
export const chosen = (form: HTMLElement) => within(within(form).getByRole("radiogroup", { name: "Notice period" })).getAllByRole("radio").find((r) => r.getAttribute("aria-checked") === "true")?.textContent;
export const box = (form: HTMLElement, name: string) => within(form).getByLabelText<HTMLInputElement>(name, { selector: "input, textarea" });
export const type = (form: HTMLElement, name: string, value: string) => { fireEvent.change(box(form, name), { target: { value } }); };
export const figure = (form: HTMLElement, name: string) => within(form).getByRole<HTMLInputElement>("textbox", { name }).value;
export const saveButton = (form: HTMLElement) => within(form).getByRole<HTMLButtonElement>("button", { name: "Save the update call" });
export const press = (form: HTMLElement) => { fireEvent.click(saveButton(form)); };
export const savedLine = () => renderHook(() => useCallSavedLine(DANA)).result.current;
export const workedOut = (form: HTMLElement, name: string, value: string) => waitFor(() => { expect(figure(form, name)).toBe(value); }, { timeout: 3000 });
export const RELOAD = "Reload their version (what you typed here is kept)";

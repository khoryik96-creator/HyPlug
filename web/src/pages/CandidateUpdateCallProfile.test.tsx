// A candidate's update call asks for their notice period and salary as the
// screening call does (1.257.0), filled in with what the profile has, and
// puts only what was changed on it on the profile.
import { cleanup, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Candidate, type Permission } from "../api/client";
import { setToken } from "../auth";
import { readCallDraft, RESTORED, writeCallDraft } from "../components/callDraft";
import { useCallSavedLine } from "../components/savedCalls";
import { A_SAVE_KEY, failure, ok, RECRUITER, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { CandidateCall } from "./ReferenceCheck";

const CALLER: Permission[] = [...RECRUITER, "notes:create", "notes.sensitive:read"];
const PAY = { version: 5, updatedAt: "2026-11-01T00:00:00Z", salaryNotes: "Bonus paid in March",
  currentSalary: { amount: "8500", currency: "MYR", period: "month" as const, description: "8,200 + 300 car allowance" },
  expectedSalary: { min: "9500", max: null, currency: "MYR", period: "month" as const } };
const dana = testCandidate({ id: "cand_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Dana Lim", firstName: "Dana", lastName: "Lim", noticePeriod: { value: 1, unit: "month" }, compensation: PAY });
const DANA = `#/candidates/${dana.id}`;
const SAVE = "/v1/candidates/{candidateId}/screening-calls";

/** The server: them, the company's settings, and the salary worked out from its first number ("11k" is 11,000). */
function serve(candidate: Candidate, answer: () => unknown = () => saved()) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings()
      : path === "/v1/me" ? { user: { id: "usr_1", email: "aina@agency.test", name: "Aina" }, permissions: [] }
        : path === "/v1/candidates/{candidateId}" ? candidate
          : path === "/v1/dictations/sorts/{sortId}" ? { id: "dso_1", status: "done", other: "Has a cat.", error: null, sections: [
            { key: "next_steps", text: "Call on Friday." }, { key: "current_salary", text: "RM 9,000 since July." }, { key: "expected_salary", text: "Wants a car." }, { key: "notice_period", text: "Two weeks." }] }
            : { items: [], enabled: false, usedTokens: 0, monthlyTokens: 0, usedPercent: 0 },
  ))) as never);
  const read = (t: string) => { const m = /([\d,]+)(k?)/.exec(t); return m?.[1] ? `${String(Number(m[1].replaceAll(",", "")) * (m[2] ? 1000 : 1))}.00` : null; };
  return vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { current: string; expected: string } }) => Promise.resolve(
    path === "/v1/salary-calculations" ? ok({ base: read(init.body.current) ?? "0", allowances: "0", bonus: "0", monthly: read(init.body.current) ?? "0", annualMonths: 12, hasCurrent: read(init.body.current) !== null,
      reviewRequired: false, ...(read(init.body.expected) ? { expectedMin: read(init.body.expected) } : {}), warnings: [], excluded: [], currentPeriod: "month", expectedPeriod: "month" })
      : path === "/v1/dictations/sorts" ? ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null })
        : answer(),
  )) as never);
}
const saved = (salaryApplied = true) => ok({ candidate: { ...dana, version: 4 }, noteId: "note_1", transcriptNoteId: null, sourceKept: false, salaryApplied,
  call: { id: "scl_1", kind: "update_call", calledOn: "2026-12-23", calledBy: "usr_1", calledByName: "Aina", noteId: "note_1", salaryRecorded: salaryApplied, createdAt: "2026-12-23T00:00:00Z" } });
/** The calls saved, whatever else was asked of the server. */
const sent = (post: { mock: { calls: unknown[][] } }) => post.mock.calls.filter((c) => c[0] !== "/v1/salary-calculations" && c[0] !== "/v1/dictations/sorts");
const bodyOf = (post: { mock: { calls: unknown[][] } }, n = 0) => sentBody({ mock: { calls: sent(post) } }, n);

async function openForm(candidate = dana, permissions = CALLER) {
  renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={permissions} />);
  return screen.findByRole("form", { name: "Update call" });
}
const choose = (form: HTMLElement, name: string) => { fireEvent.click(within(within(form).getByRole("radiogroup", { name: "Notice period" })).getByRole("radio", { name })); };
const chosen = (form: HTMLElement) => within(within(form).getByRole("radiogroup", { name: "Notice period" })).getAllByRole("radio").find((r) => r.getAttribute("aria-checked") === "true")?.textContent;
const box = (form: HTMLElement, name: string) => within(form).getByLabelText<HTMLInputElement>(name, { selector: "input, textarea" });
const type = (form: HTMLElement, name: string, value: string) => { fireEvent.change(box(form, name), { target: { value } }); };
const figure = (form: HTMLElement, name: string) => within(form).getByRole<HTMLInputElement>("textbox", { name }).value;
const saveButton = (form: HTMLElement) => within(form).getByRole<HTMLButtonElement>("button", { name: "Save the update call" });
const press = (form: HTMLElement) => { fireEvent.click(saveButton(form)); };
const savedLine = () => renderHook(() => useCallSavedLine(DANA)).result.current;
const workedOut = (form: HTMLElement, name: string, value: string) => waitFor(() => { expect(figure(form, name)).toBe(value); }, { timeout: 3000 });
const RELOAD = "Reload their version (what you typed here is kept)";

beforeEach(() => { setToken(`h.${btoa(JSON.stringify({ tid: "tnt_1", sub: "usr_1", jti: "sess_1", exp: 4_000_000_000 })).replace(/=+$/, "")}.s`); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); window.location.hash = ""; });

describe("the notice period and salary on an update call", () => {
  it("open filled in with what the profile has, in the screening call's order, with nothing to save yet", async () => {
    serve(dana);
    const form = await openForm();
    expect(chosen(form)).toBe("1 month");
    expect(box(form, "Current salary breakdown").value).toBe("8,200 + 300 car allowance");
    expect(box(form, "Expected salary").value).toBe("MYR 9500 per month");
    expect(box(form, "Salary notes").value).toBe("Bonus paid in March");
    expect(figure(form, "Current salary amount")).toBe("8,500");
    expect(within(form).queryByLabelText("Availability and notice"), "the notice period has its buttons instead").toBeNull();
    const order = ["Other notes", "Notice period", "Salary"].map((t) => form.textContent.indexOf(t));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(saveButton(form).disabled).toBe(true);
    expect(within(form).queryByText(/Left empty/)).toBeNull();
  });

  it("puts only the notice period and the expected salary changed on the call on the profile, and says so there", async () => {
    const post = serve(dana);
    const form = await openForm();
    type(form, "Next steps", "Call back on Monday");
    choose(form, "2 weeks");
    type(form, "Expected salary", "11k");
    await workedOut(form, "Expected salary from", "11,000");
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(sent(post)[0]?.[0]).toBe(SAVE);
    expect(bodyOf(post)).toEqual({ kind: "update_call", saveKey: A_SAVE_KEY, version: 3, notes: "Next steps: Call back on Monday", sensitive: false,
      noticePeriod: { value: 2, unit: "week" },
      compensation: { expectedVersion: 5, currentSalary: null, expectedSalary: { min: "11000.00", max: null, currency: "MYR", period: "month", description: "11k" } } });
    await waitFor(() => { expect(window.location.hash).toBe(DANA); });
    expect(savedLine()).toBe("Update call saved. It is under Activity. The profile's notice period and salary are updated.");
  });

  it("does not touch the profile when neither was changed: only the note is written", async () => {
    const post = serve(dana);
    const form = await openForm();
    type(form, "Other notes", "Still looking");
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(bodyOf(post)).toEqual({ kind: "update_call", saveKey: A_SAVE_KEY, version: 3, notes: "Still looking", sensitive: false });
    await waitFor(() => { expect(window.location.hash).toBe(DANA); });
    expect(savedLine()).toBe("Update call saved. It is under Activity.");
  });

  it("saves a notice period alone, with nothing written, from the Save at the top", async () => {
    const post = serve(dana);
    const form = await openForm();
    choose(form, "3 months");
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(bodyOf(post)).toEqual({ kind: "update_call", saveKey: A_SAVE_KEY, version: 3, notes: "", sensitive: false, noticePeriod: { value: 3, unit: "month" } });
  });

  it("keeps on the profile a part emptied on the call, says so beside it, and sends nothing of it", async () => {
    const post = serve(dana);
    const form = await openForm();
    choose(form, "Not known");
    type(form, "Current salary breakdown", "");
    type(form, "Salary notes", "");
    expect(within(form).getByText("Left empty: the profile keeps 1 month.")).toBeTruthy();
    expect(await within(form).findByText("Left empty: the profile keeps RM 8,500 / month.", {}, { timeout: 3000 })).toBeTruthy();
    expect(box(form, "Current salary breakdown").getAttribute("aria-describedby"), "read out with the box").toBeTruthy();
    expect(within(form).getByText("Left empty: the profile keeps its salary notes.")).toBeTruthy();
    expect(figure(form, "Expected salary from"), "the other salary stays").toBe("9,500");
    expect(saveButton(form).disabled, "nothing to save").toBe(true);
    type(form, "Other notes", "Could not say");
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(bodyOf(post)).toEqual({ kind: "update_call", saveKey: A_SAVE_KEY, version: 3, notes: "Could not say", sensitive: false });
  });

  it("fills in a profile that had none, saying nothing of what was left empty", async () => {
    const post = serve(testCandidate({ ...dana, noticePeriod: null, compensation: null }));
    const form = await openForm();
    expect(chosen(form)).toBe("Not known");
    type(form, "Current salary breakdown", "7,200");
    await workedOut(form, "Current salary amount", "7,200");
    expect(within(form).queryByText(/Left empty/)).toBeNull();
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(bodyOf(post)).toMatchObject({ compensation: { expectedVersion: 0, currentSalary: { amount: "7200.00" }, expectedSalary: null } });
  });

  it("stops at a wrong figure, with the problem beside it, and nothing is sent", async () => {
    const post = serve(dana);
    const form = await openForm();
    fireEvent.change(within(form).getByRole("textbox", { name: "Current salary amount" }), { target: { value: "nine" } });
    press(form);
    expect(await within(form).findByText("Enter an amount like 8500 or 8,500.50 (a point before cents).")).toBeTruthy();
    expect(sent(post)).toHaveLength(0);
  });

  it("says on the profile that a later call had already set the salary, as after a screening call", async () => {
    serve(dana, () => saved(false));
    const form = await openForm();
    fireEvent.change(within(form).getByRole("textbox", { name: "Current salary amount" }), { target: { value: "9000" } });
    press(form);
    await waitFor(() => { expect(window.location.hash).toBe(`${DANA}?screeningSalary=kept`); });
  });
});

describe("a candidate changed while an update call goes on", () => {
  it("is saved again over the newer version, with what was changed there left alone", async () => {
    let tries = 0;
    const theirs = testCandidate({ ...dana, version: 4, noticePeriod: { value: 2, unit: "month" }, compensation: { ...PAY, version: 6, currentSalary: { ...PAY.currentSalary, amount: "8800" } } });
    const post = serve(dana, () => { tries += 1; return tries === 1 ? failure("CONFLICT_STALE_VERSION", "Someone else saved first.", undefined, 409) : saved(); });
    const form = await openForm();
    choose(form, "Not known"); // emptied: not a change of it, so no clash with theirs
    fireEvent.change(within(form).getByRole("textbox", { name: "Expected salary from" }), { target: { value: "11000" } });
    vi.mocked(api.GET).mockResolvedValue(ok(theirs));
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(2); });
    expect(bodyOf(post, 1)).toMatchObject({ version: 4, compensation: { expectedVersion: 6, currentSalary: null, expectedSalary: { min: "11000" } } });
    expect(bodyOf(post, 1)).not.toHaveProperty("noticePeriod");
  });

  it("is refused when the same part changed there too, with the screening call's line to reload it", async () => {
    const theirs = testCandidate({ ...dana, version: 4, noticePeriod: { value: 2, unit: "month" } });
    let tries = 0;
    const post = serve(dana, () => { tries += 1; return tries === 1 ? failure("CONFLICT_STALE_VERSION", "Someone else saved first.", undefined, 409) : saved(); });
    const form = await openForm();
    type(form, "Other notes", "Leaving soon");
    choose(form, "2 weeks");
    const reads = vi.mocked(api.GET).getMockImplementation() as unknown as (path: string) => Promise<unknown>;
    vi.mocked(api.GET).mockImplementation(((path: string) => (path === "/v1/candidates/{candidateId}" ? Promise.resolve(ok(theirs)) : reads(path))) as never);
    press(form);
    fireEvent.click(await within(form).findByRole("button", { name: RELOAD }));
    expect(sent(post)).toHaveLength(1);
    await waitFor(() => { expect(within(form).queryByRole("button", { name: RELOAD })).toBeNull(); });
    expect(chosen(form)).toBe("2 weeks");
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(2); });
    expect(bodyOf(post, 1)).toMatchObject({ version: 4, notes: "Leaving soon", noticePeriod: { value: 2, unit: "week" } });
  });
});

describe("who is asked for them", () => {
  it("shows no salary to a role that may not see or change it, or when it is restricted, but the notice period", async () => {
    for (const [candidate, permissions] of [
      [dana, CALLER.filter((p) => p !== "candidates.compensation:update")], [dana, CALLER.filter((p) => p !== "candidates.compensation:read")],
      [testCandidate({ ...dana, compensation: undefined, restrictedFields: ["compensation"] }), CALLER],
    ] as [Candidate, Permission[]][]) {
      const post = serve(candidate);
      const form = await openForm(candidate, permissions);
      expect(chosen(form)).toBe("1 month");
      expect(within(form).queryByLabelText(/salary/i)).toBeNull();
      choose(form, "2 weeks");
      press(form);
      await waitFor(() => { expect(sent(post)).toHaveLength(1); });
      expect(bodyOf(post)).toEqual({ kind: "update_call", saveKey: A_SAVE_KEY, version: 3, notes: "", sensitive: false, noticePeriod: { value: 2, unit: "week" } });
      cleanup(); vi.restoreAllMocks(); sessionStorage.clear();
    }
  });
});

describe("a spoken update call", () => {
  const sort = async (permissions: Permission[]) => {
    const post = serve(dana);
    const form = await openForm(dana, [...permissions, "dictations:create"]);
    type(form, "Call notes", "anything");
    fireEvent.click(within(form).getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(box(form, "Next steps").value).toBe("Call on Friday."); }, { timeout: 4000 });
    const asked = (post.mock.calls as unknown[][]).find((c) => c[0] === "/v1/dictations/sorts")?.[1] as { body: { sections: { key: string }[] } };
    return { form, keys: asked.body.sections.map((s) => s.key) };
  };

  it("has talk about pay in Salary notes and about notice in Other notes, as a screening call", async () => {
    const { form, keys } = await sort(CALLER);
    expect(box(form, "Salary notes").value).toBe("Bonus paid in March\nCS: RM 9,000 since July.\nES: Wants a car.");
    expect(box(form, "Other notes").value).toBe("NP: Two weeks.\nHas a cat.");
    expect(figure(form, "Current salary amount"), "the figures are the recruiter's to fill in").toBe("8,500");
    expect(keys).toEqual(expect.arrayContaining(["current_salary", "expected_salary", "notice_period"]));
  });

  it("is not asked for the salaries without the salary part", async () => {
    const { form, keys } = await sort(CALLER.filter((p) => p !== "candidates.compensation:update"));
    expect(within(form).queryByLabelText("Salary notes")).toBeNull();
    expect(keys).not.toContain("current_salary");
    expect(keys).not.toContain("expected_salary");
  });
});

describe("an update call kept through a reload", () => {
  it("brings back the notice period and salary typed, over a newer version of them, and sends the same call", async () => {
    serve(dana);
    const before = await openForm();
    choose(before, "2 weeks");
    type(before, "Expected salary", "11k");
    await workedOut(before, "Expected salary from", "11,000");
    const key = readCallDraft("candidate.update_call", dana.id)?.saveKey;
    cleanup(); vi.restoreAllMocks();
    const post = serve(testCandidate({ ...dana, version: 4, currentCompany: "Contoh Logistik", compensation: { ...PAY, version: 6, salaryNotes: "Paid in April" } }));
    const form = await openForm();
    expect(within(form).getByText(RESTORED)).toBeTruthy();
    expect(chosen(form)).toBe("2 weeks");
    expect(figure(form, "Expected salary from")).toBe("11,000");
    expect(box(form, "Salary notes").value, "theirs").toBe("Paid in April");
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(bodyOf(post)).toMatchObject({ saveKey: key, version: 4, noticePeriod: { value: 2, unit: "week" }, compensation: { expectedVersion: 6, currentSalary: null, expectedSalary: { min: "11000.00" } } });
    await waitFor(() => { expect(window.location.hash).toBe(DANA); });
    expect(readCallDraft("candidate.update_call", dana.id), "saved: not brought back").toBeNull();
  });

  it("keeps no draft when nothing was typed", async () => {
    serve(dana);
    await openForm();
    expect(readCallDraft("candidate.update_call", dana.id)).toBeNull();
  });

  it("brings back no salary to a role that stopped seeing it", async () => {
    serve(dana);
    const before = await openForm();
    fireEvent.change(within(before).getByRole("textbox", { name: "Current salary amount" }), { target: { value: "9000" } });
    choose(before, "2 weeks");
    cleanup(); vi.restoreAllMocks();
    const post = serve(dana);
    press(await openForm(dana, CALLER.filter((p) => p !== "candidates.compensation:read")));
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(bodyOf(post)).toEqual({ kind: "update_call", saveKey: A_SAVE_KEY, version: 3, notes: "", sensitive: false, noticePeriod: { value: 2, unit: "week" } });
  });

  it("has nothing to bring back when only a salary was typed, for a role that stopped seeing it", async () => {
    serve(dana);
    fireEvent.change(within(await openForm()).getByRole("textbox", { name: "Current salary amount" }), { target: { value: "9000" } });
    expect(readCallDraft("candidate.update_call", dana.id)).not.toBeNull();
    cleanup(); vi.restoreAllMocks(); serve(dana);
    const form = await openForm(dana, CALLER.filter((p) => p !== "candidates.compensation:read"));
    expect(within(form).queryByText(RESTORED)).toBeNull();
    expect(readCallDraft("candidate.update_call", dana.id), "gone from the browser too").toBeNull();
  });

  it.each<[string, Permission[], string]>([["for who changes candidates", CALLER, "notes"], ["for who only writes notes", ["notes:create"], "body"]])(
    "moves words typed in Availability and notice before the update to Other notes, %s", async (_who, permissions, words) => {
      writeCallDraft("candidate.update_call", dana.id, { answers: { availability: "Can start in March", next_steps: "Send the job" }, other: "Likes Penang", spoken: "", sensitive: false, call: null, waits: null });
      const post = serve(dana);
      const form = await openForm(dana, permissions);
      await waitFor(() => { expect(box(form, "Other notes").value).toBe("Likes Penang\nAvailability and notice: Can start in March"); });
      expect(box(form, "Next steps").value).toBe("Send the job");
      press(form);
      await waitFor(() => { expect(sent(post)).toHaveLength(1); });
      expect(bodyOf(post)).toMatchObject({ [words]: "Next steps: Send the job\n\nLikes Penang\nAvailability and notice: Can start in March" });
      expect(bodyOf(post), "the profile as it was").not.toHaveProperty("noticePeriod");
    });
});

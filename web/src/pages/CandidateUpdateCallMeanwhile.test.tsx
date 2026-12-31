// A candidate changed by someone else before or while an update call with them
// is written up (1.257.0): the form has what they have now, what was typed on
// it is kept, and only that goes on the profile.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Candidate } from "../api/client";
import { candidateKey } from "../api/keys";
import { setToken } from "../auth";
import { readCallDraft } from "../components/callDraft";
import { A_SAVE_KEY, failure, ok, renderWithClient, testCandidate } from "../test-utils";
import { CandidateCall } from "./ReferenceCheck";
import { bodyOf, box, CALLER, changeThem, choose, chosen, dana, figure, openForm, PAY, press, RELOAD, saveButton, saved, sent, serve, type, workedOut } from "./updateCallTestKit";

beforeEach(() => { setToken(`h.${btoa(JSON.stringify({ tid: "tnt_1", sub: "usr_1", jti: "sess_1", exp: 4_000_000_000 })).replace(/=+$/, "")}.s`); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); window.location.hash = ""; });

/** Dana with an expectation that goes by the current salary, and as a colleague then left it: a firm figure. */
const wants = (min: string, description: string) => ({ ...PAY.expectedSalary, min, description });
const relative = testCandidate({ ...dana, compensation: { ...PAY, expectedSalary: wants("9350.00", "10%") } });
const firm = testCandidate({ ...relative, version: 4, compensation: { ...PAY, version: 6, expectedSalary: wants("12000.00", "12k firm") } });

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

  it("keeps their new current salary when only the expected one was typed in words, and sends that alone", async () => {
    let tries = 0;
    const theirs = testCandidate({ ...dana, version: 4, compensation: { ...PAY, version: 6, currentSalary: { ...PAY.currentSalary, amount: "9000", description: "9k" } } });
    const post = serve(dana, () => { tries += 1; return tries === 1 ? failure("CONFLICT_STALE_VERSION", "Someone else saved first.", undefined, 409) : saved(); });
    const form = await openForm();
    type(form, "Expected salary", "11k");
    await workedOut(form, "Expected salary from", "11,000");
    vi.mocked(api.GET).mockResolvedValue(ok(theirs));
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(2); });
    expect(bodyOf(post, 1)).toMatchObject({ version: 4, compensation: { expectedVersion: 6, currentSalary: null, expectedSalary: { min: "11000.00", description: "11k" } } });
  });

  it("works a percentage out again from the salary they changed, and saves it at once (1.307.1)", async () => {
    let tries = 0;
    const theirs = testCandidate({ ...dana, version: 4, compensation: { ...PAY, version: 6, currentSalary: { ...PAY.currentSalary, amount: "9000", description: "9k" } } });
    const post = serve(dana, () => { tries += 1; return tries === 1 ? failure("CONFLICT_STALE_VERSION", "Someone else saved first.", undefined, 409) : saved(); });
    const form = await openForm();
    type(form, "Expected salary", "10%");
    await workedOut(form, "Expected salary from", "9,350");
    changeThem(theirs);
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(2); });
    expect(bodyOf(post, 0)).toMatchObject({ version: 3, compensation: { currentSalary: null, expectedSalary: { min: "9350.00", description: "10%" } } });
    expect(bodyOf(post, 1)).toMatchObject({ version: 4, compensation: { expectedVersion: 6, currentSalary: null, expectedSalary: { min: "9900.00", description: "10%" } } });
  });

  it("puts words with no figure in them beside the salary they set, in Salary notes, and asks nothing (1.307.1)", async () => {
    let tries = 0;
    const post = serve(dana, () => { tries += 1; return tries === 1 ? failure("CONFLICT_STALE_VERSION", "Someone else saved first.", undefined, 409) : saved(); });
    const form = await openForm();
    type(form, "Current salary breakdown", "Confidential");
    expect(await within(form).findByText(/No figure could be read from the current salary/, {}, { timeout: 3000 })).toBeTruthy();
    changeThem(testCandidate({ ...dana, version: 4, compensation: { ...PAY, version: 6, salaryNotes: "Paid in June", currentSalary: { ...PAY.currentSalary, amount: "9000", description: "9k" } } }));
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(2); });
    expect(bodyOf(post, 1)).toMatchObject({ version: 4, compensation: { expectedVersion: 6, currentSalary: null, expectedSalary: null, salaryNotes: "Paid in June\nCS: Confidential" } });
  });

  it("keeps their new expected salary when only the current one was typed, though the profile's percentage was worked out again", async () => {
    let tries = 0;
    const post = serve(relative, () => { tries += 1; return tries === 1 ? failure("CONFLICT_STALE_VERSION", "Someone else saved first.", undefined, 409) : saved(); });
    const form = await openForm(relative);
    type(form, "Current salary breakdown", "9k");
    await workedOut(form, "Expected salary from", "9,900");
    changeThem(firm);
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(2); });
    expect(bodyOf(post, 1)).toMatchObject({ version: 4, compensation: { expectedVersion: 6, currentSalary: { amount: "9000.00", description: "9k" }, expectedSalary: null } });
  });

  it("asks before a figure typed over the profile's percentage goes over theirs, and keeps it", async () => {
    const post = serve(relative, () => failure("CONFLICT_STALE_VERSION", "Someone else saved first.", undefined, 409));
    const form = await openForm(relative);
    type(form, "Current salary breakdown", "9k");
    await workedOut(form, "Expected salary from", "9,900");
    fireEvent.change(within(form).getByRole("textbox", { name: "Expected salary from" }), { target: { value: "9500" } });
    changeThem(firm);
    press(form);
    fireEvent.click(await within(form).findByRole("button", { name: RELOAD }));
    await waitFor(() => { expect(within(form).queryByRole("button", { name: RELOAD })).toBeNull(); });
    expect(sent(post)).toHaveLength(1);
    expect([figure(form, "Expected salary from"), box(form, "Expected salary").value]).toEqual(["9,500", "10%"]);
  });

  it("is refused when the same part changed there too, with the screening call's line to reload it", async () => {
    const theirs = testCandidate({ ...dana, version: 4, noticePeriod: { value: 2, unit: "month" } });
    let tries = 0;
    const post = serve(dana, () => { tries += 1; return tries === 1 ? failure("CONFLICT_STALE_VERSION", "Someone else saved first.", undefined, 409) : saved(); });
    const form = await openForm();
    type(form, "Other notes", "Leaving soon");
    choose(form, "2 weeks");
    changeThem(theirs);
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

describe("an update call opened from an older copy of the candidate", () => {
  /** Opened with the copy the browser had, typed on, and then the server's answer: as they are now. */
  async function openOld(was: Candidate, now: Candidate, typed: (form: HTMLElement) => unknown = () => undefined, answer?: () => unknown) {
    const post = serve(was, answer);
    const { client } = renderWithClient(<CandidateCall candidateId={dana.id} type="update" permissions={CALLER} />);
    const form = await screen.findByRole("form", { name: "Update call" });
    await typed(form);
    changeThem(now);
    await act(() => client.invalidateQueries({ queryKey: candidateKey(dana.id) }));
    await act(() => new Promise((r) => setTimeout(r, 20))); // drawn
    return { form, post };
  }
  const older = testCandidate({ ...dana, noticePeriod: null, compensation: null }); // before the screening call a colleague saved
  const now = testCandidate({ ...dana, version: 4, noticePeriod: { value: 2, unit: "month" }, compensation: { ...PAY, version: 6, currentSalary: { ...PAY.currentSalary, amount: "9000", description: "9k" } } });

  it("fills in what they have now, though nothing was typed yet", async () => {
    const { form } = await openOld(older, now);
    await waitFor(() => { expect(chosen(form)).toBe("2 months"); });
    expect([figure(form, "Current salary amount"), figure(form, "Expected salary from"), box(form, "Salary notes").value]).toEqual(["9,000", "9,500", "Bonus paid in March"]);
    expect(saveButton(form).disabled).toBe(true);
    expect(readCallDraft("candidate.update_call", dana.id)).toBeNull();
    choose(form, "Not known");
    expect(within(form).getByText("Left empty: the profile keeps 2 months.")).toBeTruthy();
  });

  it("does so beside words already written, which are kept", async () => {
    const { form, post } = await openOld(older, now, (f) => { type(f, "Other notes", "Still keen"); });
    await waitFor(() => { expect(chosen(form)).toBe("2 months"); });
    expect([box(form, "Other notes").value, figure(form, "Current salary amount")]).toEqual(["Still keen", "9,000"]);
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(bodyOf(post)).toEqual({ kind: "update_call", saveKey: A_SAVE_KEY, version: 4, notes: "Still keen", sensitive: false });
  });

  it("keeps the part typed in the box it is typed in, the others as they are now", async () => {
    const at: { box?: HTMLElement } = {};
    const { form, post } = await openOld(dana, now, async (f) => {
      at.box = box(f, "Expected salary");
      type(f, "Expected salary", "11k");
      await workedOut(f, "Expected salary from", "11,000");
    });
    await waitFor(() => { expect(chosen(form)).toBe("2 months"); });
    expect(box(form, "Expected salary"), "the caret stays in it").toBe(at.box);
    expect([figure(form, "Expected salary from"), figure(form, "Current salary amount")]).toEqual(["11,000", "9,000"]);
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(bodyOf(post)).toEqual({ kind: "update_call", saveKey: A_SAVE_KEY, version: 4, notes: "", sensitive: false,
      compensation: { expectedVersion: 6, currentSalary: null, expectedSalary: { min: "11000.00", max: null, currency: "MYR", period: "month", description: "11k" } } });
  });

  it("shows the expected salary they have now beside the current one typed, though the profile's percentage was worked out again", async () => {
    const { form } = await openOld(relative, firm, async (f) => {
      fireEvent.change(within(f).getByRole("textbox", { name: "Expected salary from" }), { target: { value: "9500" } }); // worked out over, next
      type(f, "Current salary breakdown", "9k");
      await workedOut(f, "Expected salary from", "9,900");
    });
    await workedOut(form, "Expected salary from", "12,000");
    expect([figure(form, "Current salary amount"), box(form, "Expected salary").value]).toEqual(["9,000", "12k firm"]);
  });

  it("stays as typed when the same part was changed there too, and saving asks first", async () => {
    const { form, post } = await openOld(dana, now, (f) => { choose(f, "2 weeks"); }, () => failure("CONFLICT_STALE_VERSION", "Someone else saved first.", undefined, 409));
    expect([chosen(form), figure(form, "Current salary amount")]).toEqual(["2 weeks", "8,500"]);
    press(form);
    expect(await within(form).findByRole("button", { name: RELOAD })).toBeTruthy();
    expect(bodyOf(post)).toMatchObject({ version: 3, noticePeriod: { value: 2, unit: "week" } });
    expect(sent(post)).toHaveLength(1);
  });

  it("stays as it was once Save was pressed: tried again after a lost answer, it is the same call", async () => {
    const twoWeeks = testCandidate({ ...dana, version: 4, noticePeriod: { value: 2, unit: "week" } }); // the first try reached the server
    let tries = 0;
    const { form, post } = await openOld(dana, twoWeeks, async (f) => {
      choose(f, "2 weeks");
      press(f);
      await waitFor(() => { expect(tries).toBe(1); expect(saveButton(f).disabled).toBe(false); });
    }, () => { tries += 1; return tries === 1 ? Promise.reject(new TypeError("Failed to fetch")) : saved(); });
    expect(saveButton(form).disabled).toBe(false);
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(2); });
    expect(bodyOf(post, 1)).toEqual(bodyOf(post, 0));
  });
});

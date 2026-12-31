// A candidate's update call asks for their notice period and salary as the
// screening call does (1.257.0), filled in with what the profile has, and
// puts only what was changed on it on the profile.
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Candidate, type Permission } from "../api/client";
import { setToken } from "../auth";
import { readCallDraft, RESTORED, writeCallDraft } from "../components/callDraft";
import { A_SAVE_KEY, testCandidate } from "../test-utils";
import { bodyOf, box, CALLER, choose, chosen, dana, DANA, figure, openForm, PAY, press, SAVE, saveButton, saved, savedLine, sent, serve, type, workedOut } from "./updateCallTestKit";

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

  it("leaves out a current salary emptied beside an expectation that goes by it, which stays as it was", async () => {
    const post = serve(testCandidate({ ...dana, compensation: { ...PAY, expectedSalary: { ...PAY.expectedSalary, min: "9350", description: "10%" } } }));
    const form = await openForm();
    type(form, "Current salary breakdown", "");
    expect(within(form).getByText("Left empty: the profile keeps RM 8,500 / month.")).toBeTruthy();
    expect([figure(form, "Current salary amount"), figure(form, "Expected salary from")]).toEqual(["", "9,350"]);
    expect(saveButton(form).disabled, "nothing to save").toBe(true);
    type(form, "Other notes", "Would not say");
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(bodyOf(post)).toEqual({ kind: "update_call", saveKey: A_SAVE_KEY, version: 3, notes: "Would not say", sensitive: false });
    await waitFor(() => { expect(savedLine()).toBe("Update call saved. It is under Activity."); });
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

  it("saves words of the salary with no figure in them alone, in Salary notes, with nothing written (1.307.1)", async () => {
    const post = serve(dana);
    const form = await openForm();
    fireEvent.change(within(form).getByRole("textbox", { name: "Current salary amount" }), { target: { value: "nine" } });
    expect(saveButton(form).disabled).toBe(false);
    press(form);
    await waitFor(() => { expect(sent(post)).toHaveLength(1); });
    expect(bodyOf(post)).toEqual({ kind: "update_call", saveKey: A_SAVE_KEY, version: 3, notes: "", sensitive: false,
      compensation: { expectedVersion: 5, currentSalary: null, expectedSalary: null, salaryNotes: "Bonus paid in March\nCS: MYR nine per month" } });
    await waitFor(() => { expect(savedLine()).toContain("The profile's salary is updated. No figure could be read from the current salary: what you typed is in Salary notes."); });
  });

  it("says on the profile that a later call had already set the salary, as after a screening call", async () => {
    serve(dana, () => saved(false));
    const form = await openForm();
    fireEvent.change(within(form).getByRole("textbox", { name: "Current salary amount" }), { target: { value: "9000" } });
    press(form);
    await waitFor(() => { expect(window.location.hash).toBe(`${DANA}?screeningSalary=kept`); });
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

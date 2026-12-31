// Nothing about a salary holds a call back (1.307.1): the figures are saved as
// they stand, and what is no figure goes to Salary notes as it was typed.
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, sentBody, testCandidate } from "../test-utils";
import { formFromCompensation, type SalaryFormState, salaryProblems, toCompensationBody } from "./salaryFormState";
import { keptSalary, NOTES_MOST, notedLine, READ_FIRST_MS, settledSalary, typedMoney } from "./salaryKept";
import { baseOf } from "./screeningRebase";
import { sendAsked } from "./useCallProfile";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const HAD: SalaryFormState = { ...formFromCompensation(null), salaryNotes: "Paid in March", currentAmount: "8500", currentDescription: "8,200 + 300 car",
  expectedMin: "9500", expectedMax: "10000", expectedDescription: "9.5k to 10k" };
const NONE = formFromCompensation(null);
/** What is saved of the salary as it stands on the form, over what the profile has. */
const saved = (typed: Partial<SalaryFormState>, had = HAD) => {
  const kept = keptSalary({ ...had, ...typed }, had);
  expect(salaryProblems(kept.salary), "never refused").toEqual({});
  expect(keptSalary(kept.salary, had).salary, "sent again, it is the same").toEqual(kept.salary);
  return { ...toCompensationBody(kept.salary, 0), noted: kept.noted, cut: kept.cut };
};
const same = toCompensationBody(HAD, 0);

describe("a figure typed in its box", () => {
  it.each([
    ["8500", "MYR", "8500", "MYR"], ["8,500.50", "MYR", "8500.50", "MYR"], ["8500,50", "MYR", "8500.50", "MYR"], ["8.5k", "SGD", "8500", "SGD"], ["8,5 K", "MYR", "8500", "MYR"],
    ["RM 8,500", "SGD", "8500", "MYR"], ["12 000 sgd", "MYR", "12000", "SGD"], ["$8,500", "SGD", "8500", "SGD"], ["$8,500", "MYR", "8500", "USD"], ["US$8500", "SGD", "8500", "USD"],
    ["Rp 15.000.000", "MYR", "15000000", "IDR"], ["8.5 mil", "IDR", "8500000", "IDR"], ["1.13k", "MYR", "1130", "MYR"], ["08500.", "MYR", "8500", "MYR"], ["0", "MYR", "0", "MYR"], ["9000", "rm", "9000", "MYR"],
  ])("%s in %s is %s %s", (value, currency, amount, code) => { expect(typedMoney(value, currency)).toEqual({ amount, currency: code }); });

  it.each(["nine", "8500 nett", "8000/9000", "8k-9k", "8500 9000", "8500 per year", "-8500", "8.505", "15.000", "8.5kk", "RM 8500 SGD", "9999999999999", "."])(
    "%s is none", (value) => { expect(typedMoney(value, "MYR")).toBeNull(); });

  it("is none in a currency HyPlug cannot tell", () => {
    expect(typedMoney("9000", "R")).toBeNull();
    expect(typedMoney("9000", "")).toBeNull();
    expect(typedMoney(" ", " myr ")).toEqual({ amount: "", currency: "MYR" });
  });
});

describe("the salary a call saves", () => {
  it("is the figures as they stand, points to check or not, with nothing added to the notes", () => {
    expect(saved({})).toEqual({ ...same, noted: [], cut: false });
    expect(saved({ currentAmount: "9,250.00", currentDescription: "9k + 250 + bonus?", expectedMin: "10k", expectedMax: "" })).toMatchObject({
      currentSalary: { amount: "9250.00", description: "9k + 250 + bonus?" }, expectedSalary: { min: "10000", max: null, description: "9.5k to 10k" }, salaryNotes: "Paid in March", noted: [] });
    expect(saved({}, NONE), "none at all").toEqual({ expectedVersion: 0, currentSalary: null, expectedSalary: null, noted: [], cut: false });
  });

  it("is the profile's where the wording has no figure in it, the words in Salary notes", () => {
    expect(saved({ currentDescription: "Confidential", currentNeedsReview: true, expectedDescription: "Negotiable", expectedNeedsReview: true })).toEqual({
      ...same, salaryNotes: "Paid in March\nCS: Confidential\nES: Negotiable", noted: ["current", "expected"], cut: false });
    expect(saved({ expectedDescription: "Negotiable", expectedNeedsReview: true }, NONE), "the profile has none").toMatchObject({ expectedSalary: null, salaryNotes: "ES: Negotiable", noted: ["expected"] });
  });

  it("is a figure typed by hand beside words with none in them, which do not describe it", () => {
    const got = saved({ currentAmount: "9000", currentDescription: "Confidential", currentNeedsReview: true, expectedMin: "11000", expectedDescription: "Negotiable", expectedNeedsReview: true });
    expect(got).toMatchObject({ currentSalary: { amount: "9000" }, expectedSalary: { min: "11000", max: null }, salaryNotes: "Paid in March\nCS: Confidential\nES: Negotiable" });
    expect([got.currentSalary, got.expectedSalary].map((s) => s && "description" in s)).toEqual([false, false]);
  });

  it("is the profile's where something else than a figure was typed in its box, that in Salary notes as it reads", () => {
    expect(saved({ currentAmount: "nine", currentPeriod: "day" })).toEqual({ ...same, salaryNotes: "Paid in March\nCS: MYR nine per day", noted: ["current"], cut: false });
    expect(saved({ expectedMin: "12k", expectedMax: "nego", expectedDescription: "12k or so" }).salaryNotes).toBe("Paid in March\nES: MYR 12k - nego per month (12k or so)");
    expect(saved({ currentAmount: "9000", currentCurrency: "R" }), "nor in no currency").toMatchObject({ currentSalary: same.currentSalary, salaryNotes: "Paid in March\nCS: R 9000 per month" });
    expect(saved({ expectedMin: "RM 8000", expectedMax: "SGD 9000" }), "nor in two").toMatchObject({ expectedSalary: same.expectedSalary, noted: ["expected"] });
  });

  it("is a range either way round, and one figure in either box", () => {
    expect(saved({ expectedMin: "13,000", expectedMax: "12k" }).expectedSalary).toMatchObject({ min: "12000", max: "13000" });
    expect(saved({ expectedMin: "9500", expectedMax: "9000" }).expectedSalary, "the from the profile had").toMatchObject({ min: "9000", max: "9500" });
    expect(saved({ expectedMin: "11000" }).expectedSalary, "above the to the profile had, which is over").toMatchObject({ min: "11000", max: null });
    expect(saved({ expectedMin: "9800" }).expectedSalary, "below it").toMatchObject({ min: "9800", max: "10000" });
    expect(saved({ expectedMin: "", expectedMax: "SGD 9000" }).expectedSalary).toMatchObject({ min: "9000", max: null, currency: "SGD" });
    expect(saved({ expectedMin: "RM 8000", expectedMax: "9000", expectedCurrency: "SGD" }).expectedSalary, "the currency said once").toMatchObject({ min: "8000", max: "9000", currency: "MYR" });
  });

  it("is none where the wording or the figure was emptied, what was typed beside it kept in Salary notes", () => {
    expect(saved({ currentDescription: "", currentNeedsReview: true, expectedDescription: "", expectedNeedsReview: true }), "emptied, not read yet").toMatchObject({ currentSalary: null, expectedSalary: null, noted: [] });
    expect(saved({ currentAmount: "", expectedMin: "", expectedMax: "" }), "beside the profile's own wording").toMatchObject({ currentSalary: null, expectedSalary: null, noted: [] });
    expect(saved({ currentAmount: "", currentDescription: "9k from May" })).toMatchObject({ currentSalary: null, salaryNotes: "Paid in March\nCS: 9k from May" });
  });

  it("has words the notes hold already only once, and never more than the notes take", () => {
    expect(saved({ salaryNotes: "CS: Confidential, she says", currentDescription: "Confidential", currentNeedsReview: true })).toMatchObject({ salaryNotes: "CS: Confidential, she says", noted: ["current"] });
    const full = saved({ salaryNotes: `First ${"a".repeat(NOTES_MOST - 6)}`, currentDescription: "Confidential", currentNeedsReview: true });
    expect(full.salaryNotes).toHaveLength(NOTES_MOST);
    expect(full.salaryNotes).toMatch(/^…aaa.*\nCS: Confidential$/s);
    expect(full.cut).toBe(true);
  });
});

describe("Save pressed before the wording typed was read", () => {
  const read = { base: "9000", allowances: "0", bonus: "0", monthly: "9000.00", annualMonths: 12, hasCurrent: true, currentCurrency: "MYR", expectedMin: "9900.00", reviewRequired: true,
    warnings: ["A point to check."], excluded: [], currentPeriod: "month", expectedPeriod: "month" };
  const typed: SalaryFormState = { ...HAD, currentDescription: "9k + OT", currentNeedsReview: true, currentByHand: false, expectedDescription: "10%", expectedNeedsReview: true, calculationPending: true };

  it.each([false, true])("reads it first (an update call: %s)", async (updateCall) => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(read));
    const { salary, noted } = await settledSalary(typed, HAD, updateCall);
    expect(sentBody(post)).toEqual({ current: "9k + OT", expected: "10%", currentCurrency: "MYR", expectedCurrency: "MYR" });
    expect(toCompensationBody(salary, 0)).toMatchObject({ currentSalary: { amount: "9000.00", description: "9k + OT" }, expectedSalary: { min: "9900.00", max: null, description: "10%" }, salaryNotes: "Paid in March" });
    expect([salary.calculationPending, noted]).toEqual([false, []]);
  });

  it("asks an update call's wording typed on it alone, and the profile's own expectation again when it goes by that", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(read));
    const expected = async (had: SalaryFormState) => {
      const base = { ...baseOf(testCandidate()), salary: had }, salary = { ...had, currentDescription: "9k + OT", currentNeedsReview: true, calculationPending: true };
      const sent = await sendAsked("cand_1", { base, profile: base.profile, availability: base.availability, salary }, () => Promise.resolve("saved"), { on: "update", put: () => undefined });
      return toCompensationBody(sent.draft.salary, 0).expectedSalary;
    };
    expect(await expected(HAD)).toEqual(same.expectedSalary);
    expect(sentBody(post)).toMatchObject({ current: "9k + OT", expected: "" });
    expect(await expected({ ...HAD, expectedDescription: "10%" })).toMatchObject({ min: "9900.00", max: null });
  });

  it("leaves the salary of a role without it alone: nothing read, nothing said", async () => {
    const post = vi.spyOn(api, "POST"), put = vi.fn(), base = baseOf(testCandidate());
    const asked = { base, profile: base.profile, availability: base.availability, salary: typed };
    const { draft, noted } = await sendAsked("cand_1", asked, () => Promise.resolve("saved"), { on: null, put });
    expect([draft.salary, noted]).toEqual([typed, ""]);
    await expect(sendAsked("cand_1", asked, () => Promise.reject(new TypeError("Failed to fetch")), { on: null, put })).rejects.toThrow("Failed to fetch");
    expect([post.mock.calls, put.mock.calls]).toEqual([[], []]);
  });

  it("reads nothing when nothing is left to read", async () => {
    const post = vi.spyOn(api, "POST");
    await settledSalary({ ...typed, calculationPending: false }, HAD, false);
    await settledSalary({ ...HAD, currentDescription: "", currentNeedsReview: true, expectedDescription: "", calculationPending: true }, HAD, false);
    expect(post).not.toHaveBeenCalled();
  });

  it("saves the call with the words in Salary notes when they cannot be read now, or not soon enough", async () => {
    const words = { ...same, salaryNotes: "Paid in March\nCS: 9k + OT\nES: 10%" };
    vi.spyOn(api, "POST").mockResolvedValueOnce(failure("SERVICE_UNAVAILABLE", "Could not calculate.", undefined, 503)).mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockReturnValue(new Promise(() => undefined));
    expect(toCompensationBody((await settledSalary(typed, HAD, false)).salary, 0)).toEqual(words);
    expect(toCompensationBody((await settledSalary(typed, HAD, true)).salary, 0)).toEqual(words);
    vi.useFakeTimers();
    const late = settledSalary(typed, HAD, false);
    await vi.advanceTimersByTimeAsync(READ_FIRST_MS);
    expect(toCompensationBody((await late).salary, 0)).toEqual(words);
  });
});

it("says once saved whose words went to Salary notes", () => {
  expect(notedLine({ noted: [], cut: false })).toBe("");
  expect(notedLine({ noted: ["current", "expected"], cut: false })).toBe(" No figure could be read from the current and expected salary: what you typed is in Salary notes.");
  expect(notedLine({ noted: ["expected"], cut: true })).toBe(" No figure could be read from the expected salary: what you typed is in Salary notes. Salary notes were full, so their oldest words were left out.");
});

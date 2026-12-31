// What an update call puts on the profile (updateCall.ts), one part at a time.
import { describe, expect, it } from "vitest";

import { testCandidate } from "../test-utils";
import type { Asked } from "./screeningDraft";
import { baseOf, rebase } from "./screeningRebase";
import { changedOnCall, leftEmpty, saidOver, toSaveOnCall, typedOnCall, updatedLine } from "./updateCall";

const PAY = { version: 5, updatedAt: "2026-11-01T00:00:00Z", salaryNotes: "Bonus paid in March",
  currentSalary: { amount: "8500", currency: "MYR", period: "month" as const, description: "8,200 + 300 car allowance" },
  expectedSalary: { min: "9500", max: "10000", currency: "MYR", period: "month" as const } };
const dana = testCandidate({ noticePeriod: { value: 2, unit: "month" }, compensation: PAY });
const asOpened = (c = dana): Asked => { const base = baseOf(c); return { base, profile: base.profile, availability: base.availability, salary: base.salary }; };
const salary = (over: Partial<Asked["salary"]>, a = asOpened()): Asked => ({ ...a, salary: { ...a.salary, ...over } });
const notice = (noticeValue: string, noticeUnit = "month", a = asOpened()): Asked => ({ ...a, profile: { ...a.profile, noticeValue, noticeUnit } as Asked["profile"] });

describe("what an update call sends for the profile", () => {
  it("is nothing when nothing was changed on it", () => {
    expect(changedOnCall(asOpened(), true)).toEqual({});
    expect(typedOnCall(asOpened())).toBe(false);
  });

  it("is each part changed, on its own, over the salary's version", () => {
    expect(changedOnCall(notice("1"), true)).toEqual({ noticePeriod: { value: 1, unit: "month" } });
    expect(changedOnCall(salary({ expectedMin: "11,000", expectedMax: "", expectedDescription: "11k" }), true)).toEqual({ compensation: {
      expectedVersion: 5, currentSalary: null, expectedSalary: { min: "11000", max: null, currency: "MYR", period: "month", description: "11k" } } });
    expect(changedOnCall(salary({ currentAmount: "9000" }), true)).toEqual({ compensation: {
      expectedVersion: 5, currentSalary: { amount: "9000", currency: "MYR", period: "month", description: "8,200 + 300 car allowance" }, expectedSalary: null } });
    expect(changedOnCall(salary({ salaryNotes: "Bonus paid in March\nCS: a counter offer" }), true)).toEqual({ compensation: {
      expectedVersion: 5, currentSalary: null, expectedSalary: null, salaryNotes: "Bonus paid in March\nCS: a counter offer" } });
  });

  it("leaves out a part emptied, and a salary worked out again to what it was", () => {
    expect(changedOnCall(notice(""), true)).toEqual({});
    expect(changedOnCall(salary({ currentAmount: "", currentDescription: "", expectedMin: "", expectedMax: "", salaryNotes: " " }), true)).toEqual({});
    expect(changedOnCall(salary({ expectedMin: "9500.00", expectedMax: "10000.00", expectedDescription: "MYR 9500 - 10000 per month", calculationPending: false }), true)).toEqual({});
  });

  it("never has the salary for who does not see it, whatever the form holds", () => {
    expect(changedOnCall(salary({ currentAmount: "9000" }), false)).toEqual({});
    expect(toSaveOnCall(salary({ currentAmount: "nine" }), false)).toBe(false);
  });

  it("is something to save when a figure, or words with none in them, were typed, never when parts were emptied (1.307.1)", () => {
    const words = { currentNeedsReview: true, calculationPending: true };
    for (const typed of [{ currentAmount: "9000" }, { currentAmount: "nine" }, { currentDescription: "Confidential", ...words }, { salaryNotes: "Paid in June" }]) {
      expect(toSaveOnCall(salary(typed), true), JSON.stringify(typed)).toBe(true);
    }
    expect(toSaveOnCall(notice("3"), true)).toBe(true);
    const said = asOpened(testCandidate({ compensation: { ...PAY, salaryNotes: "CS: Confidential" } }));
    for (const a of [asOpened(), salary({ currentDescription: "Confidential", ...words }, said), salary({ currentAmount: "8,500.00" }), salary({ currentAmount: "", currentDescription: "" }), salary({ salaryNotes: "" }), notice("")]) {
      expect(toSaveOnCall(a, true), JSON.stringify(a.salary)).toBe(false);
    }
  });
});

describe("a part left empty on an update call", () => {
  it("says what the profile keeps, only where it had something", () => {
    const emptied = salary({ currentAmount: "", currentDescription: "", expectedMin: "", expectedMax: "", expectedDescription: "", salaryNotes: "" }, notice(""));
    expect(leftEmpty(emptied, "2 months")).toEqual({
      notice: "Left empty: the profile keeps 2 months.", current: "Left empty: the profile keeps RM 8,500 / month.",
      expected: "Left empty: the profile keeps RM 9,500 – 10,000 / month.", salaryNotes: "Left empty: the profile keeps its salary notes.",
    });
    expect(leftEmpty(asOpened(), "2 months")).toEqual({});
    expect(leftEmpty(asOpened(testCandidate({ noticePeriod: null, compensation: null })), "")).toEqual({});
  });

  it("does not say so while the wording is still being worked out", () => {
    expect(leftEmpty(salary({ currentAmount: "", currentNeedsReview: true, calculationPending: true }), "")).toEqual({});
  });

  it("counts as not typed over a newer version of the candidate: no clash, and the line says what they have now", () => {
    const newer = theirs({ noticePeriod: { value: 3, unit: "month" } }, { currentSalary: { ...PAY.currentSalary, amount: "8800" } });
    const a = salary({ currentAmount: "", currentDescription: "", expectedMin: "11000", salaryNotes: "" }, notice(""));
    const over = saidOver(a, newer);
    expect(over.clash).toBe(false);
    expect([over.profile.noticeValue, over.salary.currentAmount, over.salary.salaryNotes, over.salary.expectedMin]).toEqual(["", "", "", "11000"]);
    expect(leftEmpty(over, "3 months")).toMatchObject({ notice: "Left empty: the profile keeps 3 months.", current: "Left empty: the profile keeps RM 8,800 / month." });
    expect(changedOnCall(over, true)).toEqual({ compensation: { expectedVersion: 6, currentSalary: null, expectedSalary: expect.objectContaining({ min: "11000" }) as unknown } });
    expect(rebase(a.base, newer, a).clash, "as the screening call counts it, emptied is a change").toBe(true);
  });
});

/** Dana, changed by someone else meanwhile. */
const theirs = (over: Parameters<typeof testCandidate>[0], pay: Partial<typeof PAY> = {}) => testCandidate({ ...dana, version: 4, compensation: { ...PAY, version: 6, ...pay }, ...over });

describe("a salary worked out on the call, and the other one changed by someone else meanwhile", () => {
  // What working the wording out leaves on the form: marks that nothing is left to check, where the profile has none.
  const settled = { calculationPending: false, currentNeedsReview: false, expectedNeedsReview: false };

  it("keeps theirs, and sends the one typed alone", () => {
    const expected = saidOver(salary({ expectedMin: "11000.00", expectedMax: "", expectedDescription: "11k", ...settled }), theirs({}, { currentSalary: { ...PAY.currentSalary, amount: "9000", description: "9k basic" } }));
    expect(expected.clash).toBe(false);
    expect([expected.salary.currentAmount, expected.salary.currentDescription, expected.salary.expectedMin]).toEqual(["9000", "9k basic", "11000.00"]);
    expect(changedOnCall(expected, true).compensation).toMatchObject({ expectedVersion: 6, currentSalary: null, expectedSalary: { min: "11000.00" } });
    const current = saidOver(salary({ currentAmount: "9200", ...settled }), theirs({}, { expectedSalary: { ...PAY.expectedSalary, min: "12000", max: "12500" } }));
    expect(current.clash).toBe(false);
    expect([current.salary.currentAmount, current.salary.expectedMin]).toEqual(["9200", "12000"]);
    expect(changedOnCall(current, true).compensation).toMatchObject({ currentSalary: { amount: "9200" }, expectedSalary: null });
  });

  it("clashes when both changed the same one, also one still being read", () => {
    const newer = theirs({}, { expectedSalary: { ...PAY.expectedSalary, min: "12000" } });
    expect(saidOver(salary({ expectedMin: "11000", expectedDescription: "11k", ...settled }), newer).clash).toBe(true);
    expect(saidOver(salary({ expectedDescription: "11k", expectedNeedsReview: true, calculationPending: true }), newer).clash).toBe(true);
  });

  it("has an expectation that goes by the current salary worked out again over the one it now stands beside", () => {
    const typed = salary({ expectedMin: "9350", expectedMax: "", expectedDescription: "10%", ...settled });
    const again = saidOver(typed, theirs({}, { currentSalary: { ...PAY.currentSalary, amount: "9000" } }));
    expect(again).toMatchObject({ clash: false, salary: { currentAmount: "9000", expectedDescription: "10%", expectedNeedsReview: true, calculationPending: true } });
    expect(saidOver(typed, theirs({ currentCompany: "Contoh Logistik" })).salary.calculationPending, "their salary as it was").toBe(false);
    const byTheirs = saidOver(salary({ currentAmount: "9200", ...settled }), theirs({}, { expectedSalary: { ...PAY.expectedSalary, min: "9775", description: "15%" } as never }));
    expect(byTheirs.salary, "their percentage, over the current salary said here").toMatchObject({ expectedDescription: "15%", expectedNeedsReview: true, calculationPending: true });
    const emptied = saidOver(salary({ currentAmount: "9200", expectedMin: "", expectedMax: "", expectedDescription: "", ...settled }), theirs({}, { expectedSalary: { ...PAY.expectedSalary, min: "9775", description: "15%" } as never }));
    expect(emptied.salary, "none said here").toMatchObject({ expectedMin: "", calculationPending: false });
  });

  it("does not count the profile's own percentage, only worked out from the current salary said, as said on the call", () => {
    const wants = (min: string, description: string) => ({ expectedSalary: { min, max: null, currency: "MYR", period: "month" as const, description } as never });
    const relative = asOpened(testCandidate({ ...dana, compensation: { ...PAY, ...wants("9350", "10%") } }));
    const typed = salary({ currentAmount: "9000", currentDescription: "9k", expectedMin: "9900.00", expectedByHand: false, ...settled }, relative);
    const firm = saidOver(typed, theirs({}, wants("12000", "12k firm")));
    expect(firm).toMatchObject({ clash: false, salary: { currentAmount: "9000", expectedMin: "12000", expectedDescription: "12k firm", calculationPending: false } });
    expect(changedOnCall(firm, true).compensation).toMatchObject({ expectedVersion: 6, currentSalary: { amount: "9000" }, expectedSalary: null });
    expect(saidOver(typed, theirs({}, wants("9775", "15%"))).salary, "their percentage, of the current salary said here")
      .toMatchObject({ currentAmount: "9000", expectedDescription: "15%", expectedNeedsReview: true, calculationPending: true });
    expect(saidOver(typed, theirs({ currentCompany: "Contoh Logistik" }, wants("9350", "10%"))), "theirs as it was")
      .toMatchObject({ clash: false, salary: { expectedMin: "9900.00", expectedDescription: "10%", calculationPending: false } });
    const byHand = saidOver({ ...typed, salary: { ...typed.salary, expectedMin: "9,500", expectedByHand: true } }, theirs({}, wants("12000", "12k firm")));
    expect(byHand, "a figure typed over it was said").toMatchObject({ clash: true, salary: { expectedMin: "9,500", expectedDescription: "10%" } });
  });
});

it("says on the profile what of it was updated", () => {
  const compensation = { expectedVersion: 5, currentSalary: null, expectedSalary: null };
  expect(updatedLine({ noticePeriod: { value: 1, unit: "month" }, compensation })).toBe(" The profile's notice period and salary are updated.");
  expect(updatedLine({ compensation })).toBe(" The profile's salary is updated.");
  expect(updatedLine({ noticePeriod: { value: 1, unit: "month" } })).toBe(" The profile's notice period is updated.");
  expect(updatedLine({})).toBe("");
});

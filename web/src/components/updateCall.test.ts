// What an update call puts on the profile (updateCall.ts), one part at a time.
import { describe, expect, it } from "vitest";

import { testCandidate } from "../test-utils";
import type { Asked } from "./screeningDraft";
import { baseOf, rebase } from "./screeningRebase";
import { changedOnCall, leftEmpty, problemsOnCall, saidOnly, typedOnCall, updatedLine } from "./updateCall";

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
    expect(problemsOnCall(salary({ currentAmount: "nine" }), false)).toEqual({});
  });

  it("asks for a wrong figure only when the salary was typed on", () => {
    expect(Object.keys(problemsOnCall(salary({ currentAmount: "nine" }), true))).toEqual(["currentSalary.amount"]);
    expect(problemsOnCall(asOpened(testCandidate({ compensation: { ...PAY, currentSalary: { ...PAY.currentSalary, currency: "RM" } } })), true)).toEqual({});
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

  it("counts as not typed over a newer version of the candidate: theirs is taken, with no clash", () => {
    const theirs = testCandidate({ ...dana, version: 4, noticePeriod: { value: 3, unit: "month" }, compensation: { ...PAY, version: 6, currentSalary: { ...PAY.currentSalary, amount: "8800" } } });
    const a = salary({ currentAmount: "", currentDescription: "", expectedMin: "11000" }, notice(""));
    const over = rebase(a.base, theirs, saidOnly(a));
    expect(over.clash).toBe(false);
    expect([over.profile.noticeValue, over.salary.currentAmount, over.salary.expectedMin]).toEqual(["3", "8800", "11000"]);
    expect(rebase(a.base, theirs, a).clash, "as the screening call counts it, emptied is a change").toBe(true);
  });
});

it("says on the profile what of it was updated", () => {
  const compensation = { expectedVersion: 5, currentSalary: null, expectedSalary: null };
  expect(updatedLine({ noticePeriod: { value: 1, unit: "month" }, compensation })).toBe(" The profile's notice period and salary are updated.");
  expect(updatedLine({ compensation })).toBe(" The profile's salary is updated.");
  expect(updatedLine({ noticePeriod: { value: 1, unit: "month" } })).toBe(" The profile's notice period is updated.");
  expect(updatedLine({})).toBe("");
});

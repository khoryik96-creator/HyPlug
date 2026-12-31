import { expect, it } from "vitest";

import { testCandidate } from "../test-utils";
import { baseOf, rebase } from "./screeningRebase";

it("keeps what was typed on the call over a newer version, and tells when the same field changed there too", () => {
  const was = testCandidate({ nationality: "MY", currentCompany: "Contoh Berhad" });
  const old = baseOf(was);
  const typed = { profile: { ...old.profile, nationality: "SG" }, availability: "passive" as const, salary: { ...old.salary, salaryNotes: "Wants 10% more" } };

  const cv = rebase(old, testCandidate({ ...was, version: was.version + 1, currentCompany: "Maju Foods" }), typed);
  expect(cv.clash).toBe(false);
  expect([cv.base.version, cv.profile.nationality, cv.profile.currentCompany, cv.availability, cv.salary.salaryNotes])
    .toEqual([was.version + 1, "SG", "Maju Foods", "passive", "Wants 10% more"]); // theirs where not typed here

  const same = rebase(old, testCandidate({ ...was, version: was.version + 1, nationality: "SG" }), typed);
  expect(same.clash, "both set it to the same").toBe(false);
  const other = rebase(old, testCandidate({ ...was, version: was.version + 1, nationality: "ID" }), typed);
  expect([other.clash, other.profile.nationality]).toEqual([true, "SG"]);
});

it("puts words of a salary with no figure in them beside the figure changed there, without asking (1.307.1)", () => {
  const was = testCandidate({ compensation: { version: 1, updatedAt: "2026-12-01T00:00:00Z", salaryNotes: null,
    currentSalary: { amount: "5000", currency: "MYR", period: "month" as const, description: "5k" }, expectedSalary: { min: "6000", max: null, currency: "MYR", period: "month" as const } } });
  const old = baseOf(was);
  const theirs = testCandidate({ ...was, version: was.version + 1, compensation: { version: 2, updatedAt: "2026-12-02T00:00:00Z", salaryNotes: null,
    currentSalary: { amount: "5500", currency: "SGD", period: "month" as const, description: "5.5k" }, expectedSalary: { min: "7000", max: "8000", currency: "SGD", period: "month" as const } } });
  const over = (typed: Partial<typeof old.salary>) => rebase(old, theirs, { profile: old.profile, availability: null, salary: { ...old.salary, ...typed } });
  const words = { currentDescription: "Confidential", currentNeedsReview: true, expectedDescription: "Negotiable", expectedNeedsReview: true };

  const read = over(words);
  expect([read.clash, read.salary.currentAmount, read.salary.currentCurrency, read.salary.expectedMin, read.salary.expectedMax]).toEqual([false, "5500", "SGD", "7000", "8000"]);
  expect(read.salary).toMatchObject(words);
  expect(over({ ...words, calculationPending: true }).clash, "not read yet: there may be a figure in them").toBe(true);
  expect(over({ ...words, currentAmount: "5200" }).clash, "a figure typed beside them").toBe(true);
});

it("takes fields that go together from one side: never the call's salary in a currency, or notice in a unit, changed there", () => {
  const pay = { version: 1, updatedAt: "2026-12-01T00:00:00Z", salaryNotes: null, expectedSalary: null,
    currentSalary: { amount: "5000", currency: "SGD", period: "month" as const } };
  const was = testCandidate({ noticePeriod: { value: 1, unit: "month" }, compensation: pay });
  const old = baseOf(was);
  const typed = { profile: { ...old.profile, noticeValue: "2" }, availability: null, salary: { ...old.salary, currentAmount: "6000" } };
  const newer = (c: Parameters<typeof testCandidate>[0]) => testCandidate({ ...was, version: was.version + 1, ...c });

  const unit = rebase(old, newer({ noticePeriod: { value: 1, unit: "week" } }), typed);
  expect([unit.clash, unit.profile.noticeValue, unit.profile.noticeUnit], "2 months as said on the call, to be looked at").toEqual([true, "2", "month"]);

  const currency = rebase(old, newer({ compensation: { ...pay, version: 2, currentSalary: { ...pay.currentSalary, currency: "MYR" } } }), typed);
  expect([currency.clash, currency.salary.currentAmount, currency.salary.currentCurrency]).toEqual([true, "6000", "SGD"]);

  const apart = rebase(old, newer({ compensation: { ...pay, version: 2, expectedSalary: { min: "7000", max: null, currency: "MYR", period: "month" } } }), typed);
  expect([apart.clash, apart.salary.currentAmount, apart.salary.currentCurrency, apart.salary.expectedMin, apart.salary.expectedCurrency],
    "the call's current salary, their expected one").toEqual([false, "6000", "SGD", "7000", "MYR"]);
});

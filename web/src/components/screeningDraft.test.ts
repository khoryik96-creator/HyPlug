import { expect, it } from "vitest";

import { testCandidate } from "../test-utils";
import { baseOf } from "./screeningRebase";
import { noScreeningDraft, restoreScreening } from "./screeningDraft";

const ALL = { keep: true, dictate: true, sensitive: true };
const c = testCandidate({ nationality: "MY", noticePeriod: { value: 1, unit: "month" } });
const typed = (nationality: string) => {
  const base = baseOf(c);
  return JSON.parse(JSON.stringify({ v: 1, base, profile: { ...base.profile, nationality }, availability: null, salary: base.salary, other: "notes" })) as Record<string, unknown>;
};

it("brings a screening call back as it was typed, over the same version", () => {
  const d = restoreScreening(c, ALL, typed("SG"));
  expect(d?.base.version).toBe(3);
  expect(d?.profile.nationality).toBe("SG");
  expect(d?.other).toBe("notes");
});

it("over a newer version: theirs where nothing was typed; over the old one when the same field changed there too", () => {
  const newer = testCandidate({ ...c, version: 4, currentCompany: "Maju Foods" });
  const over = restoreScreening(newer, ALL, typed("SG"));
  expect(over?.base.version).toBe(4);
  expect(over?.profile.nationality).toBe("SG");
  const clash = restoreScreening(testCandidate({ ...c, version: 4, nationality: "ID" }), ALL, typed("SG"));
  expect(clash?.base.version, "saving asks first, as it would have").toBe(3);
  expect(clash?.profile.nationality).toBe("SG");
});

it("brings back nothing that is empty or cannot be read", () => {
  expect(restoreScreening(c, ALL, typed("MY"))?.other).toBe("notes");
  expect(restoreScreening(c, ALL, { ...typed("MY"), other: "" })).toBeNull();
  expect(restoreScreening(c, ALL, { v: 1, base: "x", other: "notes" })).toBeNull();
  expect(restoreScreening(c, ALL, null)).toBeNull();
  const base = baseOf(c);
  expect(noScreeningDraft({ base, profile: base.profile, availability: base.availability, salary: base.salary, answers: {}, other: "", spoken: "", sensitive: false, call: null, waits: null })).toBe(true);
});

it("counts wording not recorded in the version typed over as not there: a colleague's wording meanwhile is a clash", () => {
  const none = testCandidate({ ...c, compensation: undefined });
  const base = baseOf(none);
  expect(base.salary.currentDescription, "no wording recorded").toBeUndefined();
  const d = JSON.parse(JSON.stringify({ v: 1, base, profile: base.profile, availability: null,
    salary: { ...base.salary, currentDescription: "RM 6,000 a month", calculationPending: true, currentNeedsReview: true } })) as Record<string, unknown>;
  const theirs = testCandidate({ ...none, version: 4, compensation: {
    version: 1, updatedAt: "2026-11-01T00:00:00Z",
    currentSalary: { description: "RM 5,500", amount: "5500.00", currency: "MYR", period: "month" }, expectedSalary: null,
  } });
  const back = restoreScreening(theirs, ALL, d);
  expect(back?.base.version, "saving asks first, as it would have without the reload").toBe(3);
  expect(back?.salary.currentDescription).toBe("RM 6,000 a month");
});

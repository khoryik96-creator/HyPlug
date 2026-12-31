// What is said beside the figures of wording with no figure in it (1.307.1): once, with what happens to the words,
// and never that something must be entered: the call is saved without it.
import { describe, expect, it } from "vitest";

import { formFromCompensation, type SalaryFormState } from "./salaryFormState";
import { pointsToCheck, type SalaryRead, unreadLines, withReading } from "./salaryReading";

/** Words typed for both salaries, read, with no figure in either. */
const words: SalaryFormState = { ...formFromCompensation(null), currentDescription: "Confidential", expectedDescription: "Negotiable", currentNeedsReview: true, expectedNeedsReview: true };
const figures = { currentAmount: "8500", expectedMin: "9500" };
const SERVER = ["A salary component could not be read.", "Enter a basic salary.", "Expected salary needs review.", "Bonuses without guaranteed terms are excluded."];

it("a salary whose wording was emptied is none, once the other's is read", () => {
  const read = { hasCurrent: false, monthly: "0", currentPeriod: "month", expectedMin: "11000", expectedPeriod: "month", reviewRequired: false, warnings: [], excluded: [] } as unknown as SalaryRead;
  const { patch } = withReading({ ...words, ...figures, currentDescription: "", expectedDescription: "11k" }, read);
  expect(patch).toMatchObject({ currentAmount: "", currentDescription: "", currentNeedsReview: false, expectedMin: "11000", expectedNeedsReview: false });
});

describe("wording with no figure in it", () => {
  it("is told in one line, the figures there before standing", () => {
    expect(unreadLines(words)).toEqual(["No figure could be read from the current and expected salary. Type it here, or save the call: your words go to Salary notes."]);
    expect(unreadLines({ ...words, ...figures })).toEqual(["No figure could be read from the current and expected salary, so the figures above stay. Your words go to Salary notes."]);
    expect(unreadLines({ ...words, expectedMin: "9500" })).toEqual([
      "No figure could be read from the current salary. Type it here, or save the call: your words go to Salary notes.",
      "No figure could be read from the expected salary, so the figure above stays. Your words go to Salary notes.",
    ]);
    expect(unreadLines({ ...words, calculationPending: true }), "not read yet").toEqual([]);
    expect(unreadLines({ ...words, currentDescription: " ", expectedNeedsReview: false })).toEqual([]);
  });

  it("is not told a second time in the server's words, those about anything else kept", () => {
    const left = (f: SalaryFormState) => pointsToCheck(f, { warnings: SERVER });
    expect(left(words)).toEqual(["Bonuses without guaranteed terms are excluded."]);
    expect(left({ ...words, currentNeedsReview: false }), "8k + something").toEqual(SERVER.filter((w) => w !== "Expected salary needs review."));
    expect(left({ ...words, expectedNeedsReview: false })).toEqual(["Expected salary needs review.", "Bonuses without guaranteed terms are excluded."]);
    expect(left({ ...words, currentNeedsReview: false, expectedNeedsReview: false })).toEqual(SERVER);
  });
});

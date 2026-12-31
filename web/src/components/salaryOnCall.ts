// The salary on an update call (1.257.0), each part on its own: the wording
// typed on the call is what is read, never one the profile had already, and a
// part emptied is not said at all, so it is settled at once. An expectation
// that goes by the current salary ("10%", "same") goes by the salary the
// profile will have after the call: the figure on the form, or the profile's
// own when none was said (ScreeningSalary.tsx, updateCall.ts).
import { sameBody } from "./forms";
import { describeCurrent, describeExpected, plainAmount, type SalaryFormState } from "./salaryFormState";
import { CURRENT, EXPECTED } from "./screeningRebase";

type Part = Partial<SalaryFormState>;

/** The wording as the form shows it: as typed, or the figure in words. */
export const currentWords = (f: SalaryFormState) => f.currentDescription ?? describeCurrent(f);
export const expectedWords = (f: SalaryFormState) => f.expectedDescription ?? describeExpected(f);

/** The parts of the salary with nothing in them: wording still being worked out is something. */
export const blank = {
  current: (f: SalaryFormState) => !plainAmount(f.currentAmount) && !f.currentNeedsReview,
  expected: (f: SalaryFormState) => !plainAmount(f.expectedMin) && !plainAmount(f.expectedMax) && !f.expectedNeedsReview,
  salaryNotes: (f: SalaryFormState) => !f.salaryNotes?.trim(),
};

/** The current salary's figure as it reads ("8,500" and "8500.00" are one); "" for none. */
export const currentFigure = (f: SalaryFormState) => plainAmount(f.currentAmount)
  && [Number(plainAmount(f.currentAmount)), f.currentCurrency.trim().toUpperCase(), f.currentPeriod];
export const expectedFigure = (f: SalaryFormState) => plainAmount(f.expectedMin)
  && [Number(plainAmount(f.expectedMin)), Number(plainAmount(f.expectedMax)), f.expectedCurrency.trim().toUpperCase(), f.expectedPeriod];
/** A salary as it reads, its figures as numbers and its wording as shown: typed again as it was is no change. */
export const currentOf = (f: SalaryFormState) => plainAmount(f.currentAmount) && [currentFigure(f), currentWords(f).trim()];
export const expectedOf = (f: SalaryFormState) => plainAmount(f.expectedMin) && [expectedFigure(f), expectedWords(f).trim()];

const taken = (f: SalaryFormState, keys: (keyof SalaryFormState)[]): Part => Object.fromEntries(keys.map((k) => [k, f[k]]));
/** A wording typed back as the profile has it: its figures again, a space just typed after it kept (`exact`: none was). */
const back = (was: SalaryFormState, keys: (keyof SalaryFormState)[], typed: Part, exact: boolean): Part => ({ ...taken(was, keys), ...(exact ? {} : typed) });

/** The wording read on an update call ("" for none of it): only what was typed on it, `was` being what the profile has. */
export function toRead(f: SalaryFormState, was: SalaryFormState): { current: string; expected: string } {
  const current = f.currentNeedsReview ? currentWords(f) : "";
  const goes = dependsOnCurrent(expectedWords(f));
  if (!f.expectedNeedsReview && !(current.trim() && goes)) return { current, expected: "" };
  const now = blank.current(f) ? was : f;
  return { current: current || (goes ? describeCurrent({ ...now, currentAmount: plainAmount(now.currentAmount) }) : ""), expected: expectedWords(f) };
}

/** Whether a salary's wording is still to be read (marked and not pending: it was read, and has no figure in it). */
const stillToRead = (f: SalaryFormState, mark: "currentNeedsReview" | "expectedNeedsReview") => !!f.calculationPending && !!f[mark];

/** One of the wordings typed over. */
export function wordingTyped(f: SalaryFormState, was: SalaryFormState, typed: { currentDescription: string } | { expectedDescription: string }): Part {
  if ("currentDescription" in typed) {
    const words = typed.currentDescription.trim();
    if (!words) return currentUnsaid(f, was, { ...typed, currentAmount: "", currentNeedsReview: false });
    if (words === currentWords(was).trim()) return currentUnsaid(f, was, back(was, CURRENT, typed, typed.currentDescription === currentWords(was)));
    return { ...typed, currentNeedsReview: true, calculationPending: true };
  }
  const words = typed.expectedDescription.trim();
  const pending = stillToRead(f, "currentNeedsReview");
  if (!words) return { ...typed, expectedMin: "", expectedMax: "", expectedNeedsReview: false, calculationPending: pending };
  if (words === expectedWords(was).trim() && !(currentSaid(f, was) && dependsOnCurrent(words))) {
    return { ...back(was, EXPECTED, typed, typed.expectedDescription === expectedWords(was)), calculationPending: pending };
  }
  return { ...typed, expectedNeedsReview: true, calculationPending: true };
}

/** A figure, currency or period changed by hand. */
export function byHand<K extends keyof SalaryFormState>(f: SalaryFormState, was: SalaryFormState, key: K, value: SalaryFormState[K]): Part {
  const part: Part = { [key]: value };
  if (key === "expectedMin" || key === "expectedMax") {
    return { ...part, expectedByHand: true, expectedNeedsReview: false, calculationPending: stillToRead(f, "currentNeedsReview") };
  }
  if (key !== "currentAmount" && key !== "currentCurrency" && key !== "currentPeriod") return { ...part, expectedByHand: true };
  if (key === "currentAmount") part.currentNeedsReview = false; // its wording is not read over it
  const now = { ...f, ...part };
  if (now.currentNeedsReview) return part;
  if (blank.current(now) || sameBody(currentOf(now), currentOf(was))) return currentUnsaid(f, was, part);
  return dependsOnCurrent(expectedWords(f)) ? { ...part, expectedNeedsReview: true, calculationPending: true }
    : { ...part, calculationPending: stillToRead(f, "expectedNeedsReview") };
}

/** Whether a current salary other than the profile's is on the form (or being read). */
const currentSaid = (f: SalaryFormState, was: SalaryFormState) => !blank.current(f) && (!!f.currentNeedsReview || !sameBody(currentOf(f), currentOf(was)));

/** An expectation nobody said on the call: the profile's own wording ("10%"), only worked out again from the current salary said on it. */
export function onlyWorkedOut(f: SalaryFormState, was: SalaryFormState): boolean {
  const words = expectedWords(was).trim();
  return dependsOnCurrent(words) && expectedWords(f).trim() === words && (!!f.expectedNeedsReview || !f.expectedByHand);
}

/** No current salary said on the call any more: an expectation worked out from the one there was goes by the profile's again. */
function currentUnsaid(f: SalaryFormState, was: SalaryFormState, part: Part): Part {
  const words = expectedWords(f);
  if (!currentSaid(f, was) || !dependsOnCurrent(words)) return { ...part, calculationPending: stillToRead(f, "expectedNeedsReview") };
  if (words.trim() === expectedWords(was).trim()) return { ...part, ...taken(was, EXPECTED), calculationPending: false };
  return { ...part, expectedNeedsReview: true, calculationPending: true };
}

// Dependency validation only; all monetary calculations stay in Go.
export function dependsOnCurrent(wording: string): boolean {
  const normalized = wording
    .replace(/(\d)\s*(?:pct|per\s+cent|percen|percentage|percent)\b/gi, "$1%")
    .replace(/—/g, "–")
    .replace(/\bplus\b/gi, "+");
  const primary = normalized.split(/[+;,]/).find((part) => part.trim() && !/bonus|commission|performance/i.test(part)) ?? "";
  const percentage = /[-+]?\d+(?:\.\d+)?\s*(?:%|percent)?\s*(?:-|–|~|to)\s*[-+]?\d+(?:\.\d+)?\s*(?:%|percent)|[-+]?\d+(?:\.\d+)?\s*(?:%|percent)/gi;
  const withoutPercent = primary.replace(percentage, "");
  const relative = /%|percent|\b(?:same|similar|lateral|horizontal|maintain|match|follow)\b|no\s+(?:increment|increase|change)|as\s+current|current\s+(?:salary|package)/i;
  return !/\d/.test(withoutPercent) && relative.test(primary);
}

// A salary's wording read by the server, and its figures put on the call's
// form: a moment after typing stops (ScreeningSalary.tsx), or when Save comes
// sooner than that (salaryKept.ts). What is read stands at once, with points
// to check or without (1.307.1). Only a salary whose own wording was typed is
// touched, or an expectation that goes by it ("10%"). Wording with no figure
// in it stays marked (currentNeedsReview, expectedNeedsReview) beside the
// figure it had.
import { api, type Schemas, unwrap } from "../api/client";
import { describeCurrent, isFigure, plainAmount, type SalaryFormState } from "./salaryFormState";
import { currentWords, dependsOnCurrent, expectedWords, toRead } from "./salaryOnCall";

type Ask = Schemas["SalaryCalculationInput"];
export type SalaryRead = Schemas["SalaryCalculation"];
export type SalaryPart = "current" | "expected";

export const workOut = async (body: Ask) => unwrap(await api.POST("/v1/salary-calculations", { body }));

const CODE = /^[A-Z]{3}$/;

/** What the server is asked: the wording, and the currencies chosen for it. */
export function salaryAsk({ current, expected }: Record<SalaryPart, string>, f: Pick<SalaryFormState, "currentCurrency" | "expectedCurrency">): Ask {
  const [now, next] = [f.currentCurrency.trim().toUpperCase(), f.expectedCurrency.trim().toUpperCase()];
  return { current, expected, ...(CODE.test(now) ? { currentCurrency: now } : {}), ...(CODE.test(next) ? { expectedCurrency: next } : {}) };
}

/**
 * The wording to be read. On an update call (`was`: what the profile has) only what was typed on it; on a screening
 * call both, an expectation that goes by a current salary changed by hand by its figure.
 */
export function wordsToRead(f: SalaryFormState, was?: SalaryFormState): Record<SalaryPart, string> {
  if (was) return toRead(f, was);
  const expected = expectedWords(f);
  const byFigure = f.currentByHand && !f.currentNeedsReview && dependsOnCurrent(expected);
  return { current: byFigure ? describeCurrent({ ...f, currentAmount: plainAmount(f.currentAmount) }) : currentWords(f), expected };
}

/**
 * Whether a reading puts an expected salary in: its wording was typed, or it goes by a current one that was and was
 * not typed over by hand (a draft from before 1.307.1 does not say, having no currentByHand: it stays).
 */
function expectedAsked(f: SalaryFormState, was?: SalaryFormState): boolean {
  if (was) return !!toRead(f, was).expected;
  return !!f.expectedNeedsReview || (!!f.currentNeedsReview && f.currentByHand === false && !f.expectedByHand && dependsOnCurrent(expectedWords(f)));
}

/** What a reading puts on the form, and which salaries it gave a figure for. */
export function withReading(f: SalaryFormState, r: SalaryRead, was?: SalaryFormState): { patch: Partial<SalaryFormState>; read: SalaryPart[] } {
  const current = currentWords(f), expected = expectedWords(f);
  const [currentAsked, nextAsked] = [!!f.currentNeedsReview, expectedAsked(f, was)];
  const currentRead = currentAsked && r.hasCurrent && isFigure(r.monthly);
  const expectedRead = nextAsked && !!r.expectedMin && isFigure(r.expectedMin);
  return {
    read: [...(currentRead ? ["current" as const] : []), ...(expectedRead ? ["expected" as const] : [])],
    patch: {
      ...(currentRead
        // a daily or hourly rate stays one (1.129.0)
        ? { currentAmount: r.monthly, currentPeriod: r.currentPeriod, currentCurrency: r.currentCurrency ?? f.currentCurrency, currentDescription: current }
        // an emptied wording clears its salary
        : currentAsked && !current.trim() ? { currentAmount: "", currentDescription: "" } : {}),
      ...(expectedRead
        ? { expectedMin: r.expectedMin ?? "", expectedMax: r.expectedMax ?? "", expectedPeriod: r.expectedPeriod,
            expectedCurrency: r.expectedCurrency ?? f.expectedCurrency, expectedDescription: expected, expectedByHand: false }
        : nextAsked && !expected.trim() ? { expectedMin: "", expectedMax: "", expectedDescription: "" } : {}),
      calculationPending: false,
      currentNeedsReview: currentAsked && !currentRead && !!current.trim(),
      expectedNeedsReview: nextAsked && !expectedRead && !!expected.trim(),
    },
  };
}

/** The salaries whose wording was read and has no figure in it. */
function unreadParts(f: SalaryFormState): { part: SalaryPart; has: boolean }[] {
  if (f.calculationPending) return [];
  return [
    ...(f.currentNeedsReview && currentWords(f).trim() ? [{ part: "current" as const, has: !!f.currentAmount.trim() }] : []),
    ...(f.expectedNeedsReview && expectedWords(f).trim() ? [{ part: "expected" as const, has: !!(f.expectedMin + f.expectedMax).trim() }] : []),
  ];
}

/** What the receipt says of wording that was read and has no figure in it. */
export function unreadLines(f: SalaryFormState): string[] {
  const unread = unreadParts(f);
  const said = (has: boolean) => unread.filter((u) => u.has === has).map((u) => u.part).join(" and ");
  const stays = said(true).includes(" and ") ? "the figures above stay" : "the figure above stays";
  return [
    said(false) && `No figure could be read from the ${said(false)} salary. Type it here, or save the call: your words go to Salary notes.`,
    said(true) && `No figure could be read from the ${said(true)} salary, so ${stays}. Your words go to Salary notes.`,
  ].filter(Boolean);
}

/** What the server says of wording with no figure in it: "Enter a basic salary." asks for what nobody has to give. */
const NO_FIGURE: Record<SalaryPart, string[]> = {
  current: ["A salary component could not be read.", "Enter a basic salary."],
  expected: ["Expected salary needs review."],
};

/** The points to look at in a reading, but for those unreadLines says better. */
export function pointsToCheck(f: SalaryFormState, { warnings }: Pick<SalaryRead, "warnings">): string[] {
  const said = unreadParts(f).flatMap((u) => NO_FIGURE[u.part]);
  return warnings.filter((w) => !said.includes(w));
}

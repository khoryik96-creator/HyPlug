// What a candidate's update call puts on their profile (1.257.0): the notice
// period, the current salary, the expected salary and the salary notes, each
// on its own and only when it was changed on the call. One emptied counts as
// nothing said, so the profile keeps what it has (on a screening call,
// emptying a part clears it: ScreeningForm.tsx).
import type { Candidate, Schemas } from "../api/client";
import { toUpdateBody } from "./candidateFormState";
import { rangeText, salaryText } from "./candidateLook";
import { sameBody } from "./forms";
import { type SalaryFormState, toCompensationBody } from "./salaryFormState";
import { keptSalary } from "./salaryKept";
import { blank, currentFigure, currentOf, dependsOnCurrent, expectedOf, expectedWords, onlyWorkedOut } from "./salaryOnCall";
import type { SalaryLeft } from "./ScreeningSalary";
import type { Asked } from "./screeningDraft";
import { baseOf, CURRENT, type Draft, EXPECTED, rebase, type Rebased } from "./screeningRebase";

type Input = Schemas["ScreeningCallInput"];

/** An update call's draft (callDraft.ts), as it was named before it asked for these. */
export const UPDATE_PAGE = "candidate.update_call";

/** What of an update call counts as said on it: a part emptied, or that reads as the profile had it (a mark that
 *  nothing is left to check is no difference), is as the profile had it. */
export function saidOnly({ base, profile, availability, salary }: Asked): Draft {
  const current = !blank.current(salary) && (!!salary.currentNeedsReview || !sameBody(currentOf(salary), currentOf(base.salary)));
  const expected = !blank.expected(salary) && (!!salary.expectedNeedsReview || !sameBody(expectedOf(salary), expectedOf(base.salary)));
  const was: (keyof SalaryFormState)[] = [
    ...(current ? [] : CURRENT), ...(expected ? [] : EXPECTED), ...(blank.salaryNotes(salary) ? ["salaryNotes" as const] : []),
  ];
  const { noticeValue, noticeUnit } = base.profile;
  return {
    availability,
    profile: profile.noticeValue.trim() ? profile : { ...profile, noticeValue, noticeUnit },
    salary: { ...salary, ...from(base.salary, was) },
  };
}
const from = (salary: SalaryFormState, keys: (keyof SalaryFormState)[]) => Object.fromEntries(keys.map((k) => [k, salary[k]]));

/**
 * What was said on an update call, over a newer version of the candidate: every other part is theirs now, and one
 * emptied stays so on the form. An expectation worked out from another current salary than the one it now stands
 * beside ("10%", and their current salary changed meanwhile) is to be worked out again (calculationPending). One
 * only worked out from the current salary said here was not said itself: theirs, when they changed it.
 */
export function saidOver(asked: Asked, fresh: Candidate): Rebased {
  const said = saidOnly(asked);
  const was = asked.base.salary;
  if (onlyWorkedOut(asked.salary, was) && !sameBody(expectedOf(baseOf(fresh).salary), expectedOf(was))) {
    said.salary = { ...said.salary, ...from(was, [...EXPECTED, "expectedByHand"]) };
  }
  const next = rebase(asked.base, fresh, said);
  const { salary } = next;
  const side = EXPECTED.every((k) => said.salary[k] === asked.base.salary[k]) ? next.base.salary : said.salary; // whose expectation it is
  const emptied = (key: keyof typeof blank) => blank[key](asked.salary) && !blank[key](asked.base.salary);
  const again = !emptied("expected") && dependsOnCurrent(expectedWords(salary)) && !sameBody(currentFigure(salary), currentFigure(side));
  const empty: (keyof SalaryFormState)[] = [
    ...(emptied("current") ? CURRENT : []), ...(emptied("expected") ? EXPECTED : []), ...(emptied("salaryNotes") ? ["salaryNotes" as const] : []),
  ];
  return {
    ...next,
    profile: asked.base.profile.noticeValue && !asked.profile.noticeValue.trim() ? { ...next.profile, noticeValue: "" } : next.profile,
    salary: { ...salary, ...(again ? { expectedNeedsReview: true, calculationPending: true } : {}), ...from(asked.salary, empty) },
  };
}

/** The salary part as it reads: a mark that nothing is left to check is no difference. */
const reads = (f: SalaryFormState) => SALARY_KEYS.map((k) => f[k] || null);
const SALARY_KEYS: (keyof SalaryFormState)[] = [...CURRENT, ...EXPECTED, "salaryNotes", "calculationPending"];
const salaryTyped = (a: Asked) => !sameBody(reads(a.salary), reads(a.base.salary));

/** Whether the notice period or anything of the salary is not as the profile has it (emptied too): kept in the draft. */
export const typedOnCall = (a: Asked) => salaryTyped(a) || !sameBody(toUpdateBody(a.profile, 0).noticePeriod, toUpdateBody(a.base.profile, 0).noticePeriod);

/** What is sent of the notice period and (where it is shown) the salary: only the parts changed on the call. */
export function changedOnCall(a: Asked, salaryShown: boolean): Pick<Input, "noticePeriod" | "compensation"> {
  const out: Pick<Input, "noticePeriod" | "compensation"> = {};
  const notice = toUpdateBody(a.profile, 0).noticePeriod;
  if (notice && !sameBody(notice, toUpdateBody(a.base.profile, 0).noticePeriod)) out.noticePeriod = notice;
  if (!salaryShown) return out;
  const now = toCompensationBody(a.salary, 0);
  const current = sameBody(currentOf(a.salary), currentOf(a.base.salary)) ? null : now.currentSalary;
  const expected = sameBody(expectedOf(a.salary), expectedOf(a.base.salary)) ? null : now.expectedSalary;
  const notes = now.salaryNotes === a.base.salary.salaryNotes?.trim() ? null : now.salaryNotes;
  if (current || expected || notes) {
    out.compensation = { expectedVersion: a.base.salaryVersion, currentSalary: current, expectedSalary: expected, ...(notes ? { salaryNotes: notes } : {}) };
  }
  return out;
}

/** Whether there is something of it to save, though nothing was written: words of the salary with no figure in them too. */
export const toSaveOnCall = (a: Asked, salaryShown: boolean) =>
  Object.keys(changedOnCall({ ...a, salary: keptSalary(a.salary, a.base.salary).salary }, salaryShown)).length > 0;

/** Under each part emptied on the call, that the profile keeps what it has (`notice`: the notice period it has, in words). */
export function leftEmpty({ base, profile, salary }: Asked, notice: string): SalaryLeft & { notice?: string } {
  const keeps = (what: string) => `Left empty: the profile keeps ${what}.`;
  const had = toCompensationBody(base.salary, 0);
  return {
    ...(base.profile.noticeValue && !profile.noticeValue.trim() ? { notice: keeps(notice) } : {}),
    ...(had.currentSalary && blank.current(salary) ? { current: keeps(salaryText(had.currentSalary).join(" ")) } : {}),
    ...(had.expectedSalary && blank.expected(salary) ? { expected: keeps(rangeText(had.expectedSalary).join(" ")) } : {}),
    ...(had.salaryNotes && blank.salaryNotes(salary) ? { salaryNotes: keeps("its salary notes") } : {}),
  };
}

/** What the profile says of it once saved ("": nothing of the profile changed). */
export function updatedLine(sent: Pick<Input, "noticePeriod" | "compensation">): string {
  const parts = [sent.noticePeriod ? "notice period" : "", sent.compensation ? "salary" : ""].filter(Boolean);
  return parts.length > 0 ? ` The profile's ${parts.join(" and ")} ${parts.length > 1 ? "are" : "is"} updated.` : "";
}

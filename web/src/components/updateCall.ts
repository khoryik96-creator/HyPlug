// What a candidate's update call puts on their profile (1.257.0): the notice
// period, the current salary, the expected salary and the salary notes, each
// on its own and only when it was changed on the call. One emptied counts as
// nothing said, so the profile keeps what it has (on a screening call,
// emptying a part clears it: ScreeningForm.tsx).
import type { Schemas } from "../api/client";
import { toUpdateBody } from "./candidateFormState";
import { rangeText, salaryText } from "./candidateLook";
import { sameBody } from "./forms";
import { describeCurrent, describeExpected, plainAmount, salaryProblems, type SalaryFormState, toCompensationBody } from "./salaryFormState";
import type { SalaryLeft } from "./ScreeningSalary";
import type { Asked } from "./screeningDraft";
import { CURRENT, type Draft, EXPECTED } from "./screeningRebase";

type Input = Schemas["ScreeningCallInput"];

/** An update call's draft (callDraft.ts), as it was named before it asked for these. */
export const UPDATE_PAGE = "candidate.update_call";

/** The parts of the salary with nothing in them: wording still being worked out is something. */
const blank = {
  current: (f: SalaryFormState) => !plainAmount(f.currentAmount) && !f.currentNeedsReview,
  expected: (f: SalaryFormState) => !plainAmount(f.expectedMin) && !plainAmount(f.expectedMax) && !f.expectedNeedsReview,
  salaryNotes: (f: SalaryFormState) => !f.salaryNotes?.trim(),
};

/** What of an update call counts as said over a newer version of the candidate: an emptied part is as the profile had it. */
export function saidOnly({ base, profile, availability, salary }: Asked): Draft {
  const was: (keyof SalaryFormState)[] = [
    ...(blank.current(salary) ? CURRENT : []), ...(blank.expected(salary) ? EXPECTED : []), ...(blank.salaryNotes(salary) ? ["salaryNotes" as const] : []),
  ];
  const { noticeValue, noticeUnit } = base.profile;
  return {
    availability,
    profile: profile.noticeValue.trim() ? profile : { ...profile, noticeValue, noticeUnit },
    salary: { ...salary, ...Object.fromEntries(was.map((k) => [k, base.salary[k]])) },
  };
}

/** The salary part as it reads: a mark that nothing is left to check is no difference. */
const reads = (f: SalaryFormState) => SALARY_KEYS.map((k) => f[k] || null);
const SALARY_KEYS: (keyof SalaryFormState)[] = [...CURRENT, ...EXPECTED, "salaryNotes", "calculationPending"];
const salaryTyped = (a: Asked) => !sameBody(reads(a.salary), reads(a.base.salary));

/** Whether the notice period or anything of the salary is not as the profile has it (emptied too): kept in the draft. */
export const typedOnCall = (a: Asked) => salaryTyped(a) || !sameBody(toUpdateBody(a.profile, 0).noticePeriod, toUpdateBody(a.base.profile, 0).noticePeriod);

/** A salary as it reads, its figures as numbers and its wording as shown: typed again as it was is no change. */
const currentOf = (f: SalaryFormState) => plainAmount(f.currentAmount)
  && [Number(plainAmount(f.currentAmount)), f.currentCurrency.trim().toUpperCase(), f.currentPeriod, (f.currentDescription ?? describeCurrent(f)).trim()];
const expectedOf = (f: SalaryFormState) => plainAmount(f.expectedMin)
  && [Number(plainAmount(f.expectedMin)), Number(plainAmount(f.expectedMax)), f.expectedCurrency.trim().toUpperCase(), f.expectedPeriod, (f.expectedDescription ?? describeExpected(f)).trim()];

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

/** What stops the salary being saved (figures still to check): asked only when something of it was typed. */
export const problemsOnCall = (a: Asked, salaryShown: boolean) => (salaryShown && salaryTyped(a) ? salaryProblems(a.salary) : {});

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

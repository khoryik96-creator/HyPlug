// A screening call's draft (callDraft.ts), kept through a reload of the page
// (1.145.0): the notes and the call, and what was asked (notice period,
// nationality, work authorization, work status, salary) with the version of
// the candidate it was typed over. Brought back over a newer version (a CV
// uploaded meanwhile) as a save would be: each field typed kept, the others
// theirs; when the same field was changed there too, over the old version, so
// saving asks first.
import type { Candidate } from "../api/client";
import type { Availability } from "./candidateLook";
import type { CandidateFormState } from "./candidateFormState";
import { type CallDraftData, type CallMay, type CallParts, callPartsOf, isDraftObject, noCallParts, readCallDraft } from "./callDraft";
import type { SalaryFormState } from "./salaryFormState";
import { type Base, baseOf, rebase } from "./screeningRebase";

export const SCREENING_PAGE = "candidate.screening_call";

export interface ScreeningDraft extends CallParts {
  base: Base;
  profile: CandidateFormState;
  availability: Availability | null;
  salary: SalaryFormState;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Nothing typed, spoken, recorded or asked: not kept. */
export function noScreeningDraft(d: ScreeningDraft): boolean {
  return noCallParts(d) && d.availability === d.base.availability && same(d.profile, d.base.profile) && same(d.salary, d.base.salary);
}

/** The base a draft was typed over, as it was: a field it lacks (wording not recorded then) was
 *  not there, never the candidate's now, or a change made meanwhile would not count as one. */
function baseFrom(raw: unknown): Base | null {
  if (!isDraftObject(raw) || typeof raw.version !== "number" || typeof raw.salaryVersion !== "number"
    || !isDraftObject(raw.profile) || !isDraftObject(raw.salary)) return null;
  return {
    version: raw.version, salaryVersion: raw.salaryVersion,
    availability: typeof raw.availability === "string" ? raw.availability as Availability : null,
    profile: raw.profile as unknown as CandidateFormState,
    salary: raw.salary as unknown as SalaryFormState,
  };
}

/** The draft kept for this candidate's screening call, over their version now; null when none. */
export function restoreScreening(candidate: Candidate, may: CallMay, d: CallDraftData | null = readCallDraft(SCREENING_PAGE, candidate.id)): ScreeningDraft | null {
  if (!d) return null;
  const now = baseOf(candidate);
  const old = baseFrom(d.base);
  if (!old) return null;
  const typed = {
    profile: { ...old.profile, ...(isDraftObject(d.profile) ? d.profile : {}) },
    availability: typeof d.availability === "string" ? d.availability as Availability : null,
    salary: { ...old.salary, ...(isDraftObject(d.salary) ? d.salary : {}) },
  };
  const draft: ScreeningDraft = { ...callPartsOf(d, may), base: old, ...typed };
  if (noScreeningDraft(draft)) return null;
  if (old.version === now.version && old.salaryVersion === now.salaryVersion) return draft;
  // Changed since (a CV uploaded during the call): over their version, unless the same field changed there too.
  const next = rebase(old, candidate, typed);
  return next.clash ? draft : { ...draft, base: next.base, profile: next.profile, availability: next.availability, salary: next.salary };
}

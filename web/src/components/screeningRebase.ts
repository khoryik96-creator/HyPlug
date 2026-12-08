// A screening call started from one version of the candidate, saved after
// someone (or a CV uploaded during the call, which fills in their current job)
// changed them: what was typed is kept on top of the newer version.
import type { Candidate } from "../api/client";
import type { Availability } from "./candidateLook";
import { type CandidateFormState, formFromCandidate } from "./candidateFormState";
import { formFromCompensation, type SalaryFormState } from "./salaryFormState";

/** The candidate as the call started from them: what a change is measured against. */
export interface Base {
  version: number;
  availability: Availability | null;
  profile: CandidateFormState;
  salaryVersion: number;
  salary: SalaryFormState;
}

export const baseOf = (c: Candidate): Base => ({
  version: c.version,
  availability: c.availability ?? null,
  profile: formFromCandidate(c),
  salaryVersion: c.compensation?.version ?? 0,
  salary: formFromCompensation(c.compensation),
});

/** The profile fields a screening call asks (the rest are never sent from it). */
const ASKED = ["nationality", "waStatus", "waBasis", "waNote", "noticeValue", "noticeUnit"] as const;

export interface Draft {
  profile: CandidateFormState;
  availability: Availability | null;
  salary: SalaryFormState;
}

/**
 * The draft on top of the newer version: each field typed on the call is kept,
 * every other field is theirs. `clash` says a field was changed both here and
 * there, to different values (what was typed is kept, to be looked at).
 */
export function rebase(old: Base, fresh: Candidate, draft: Draft): Draft & { base: Base; clash: boolean } {
  const base = baseOf(fresh);
  let clash = false;
  const pick = <T>(was: T, mine: T, theirs: T): T => {
    if (mine === was) return theirs;
    if (theirs !== was && theirs !== mine) clash = true;
    return mine;
  };
  const profile = { ...base.profile };
  for (const k of ASKED) (profile as Record<string, unknown>)[k] = pick(old.profile[k], draft.profile[k], base.profile[k]);
  const availability = pick(old.availability, draft.availability, base.availability);
  const salary = { ...base.salary };
  for (const k of Object.keys({ ...old.salary, ...draft.salary }) as (keyof SalaryFormState)[]) {
    (salary as Record<string, unknown>)[k] = pick(old.salary[k], draft.salary[k], base.salary[k]);
  }
  return { base, profile, availability, salary, clash };
}

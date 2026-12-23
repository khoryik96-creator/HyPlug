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

/** The profile fields a screening call asks (the rest are never sent from it), in the groups that go together:
 *  a work authorization's status, basis and note, a notice period's number and unit. */
const ASKED = [["nationality"], ["waStatus", "waBasis", "waNote"], ["noticeValue", "noticeUnit"]] as const;
/** A salary figure goes with its currency, period and wording (1.146.1): never one side's amount in the other's currency. */
export const CURRENT: (keyof SalaryFormState)[] = ["currentAmount", "currentCurrency", "currentPeriod", "currentDescription", "currentNeedsReview"];
export const EXPECTED: (keyof SalaryFormState)[] = ["expectedMin", "expectedMax", "expectedCurrency", "expectedPeriod", "expectedDescription", "expectedNeedsReview"];
const FIGURES = [CURRENT, EXPECTED];

export interface Draft {
  profile: CandidateFormState;
  availability: Availability | null;
  salary: SalaryFormState;
}

/** A draft over a newer version of the candidate (rebase). */
export type Rebased = Draft & { base: Base; clash: boolean };

/**
 * The draft on top of the newer version: each field typed on the call is kept,
 * every other field is theirs; fields that go together are taken together, all
 * from the call when one of them was changed on it. `clash` says such a field
 * was changed both here and there, to different values (what was typed is
 * kept, to be looked at).
 */
export function rebase(old: Base, fresh: Candidate, draft: Draft): Rebased {
  const base = baseOf(fresh);
  let clash = false;
  /** Into out (theirs, as it comes), each group typed on the call, from mine. */
  const merge = <T extends object>(out: T, was: T, mine: T, theirs: T, groups: readonly (readonly (keyof T)[])[]) => {
    for (const keys of groups) {
      if (keys.every((k) => mine[k] === was[k])) continue; // not typed here: theirs
      if (keys.some((k) => theirs[k] !== was[k]) && keys.some((k) => theirs[k] !== mine[k])) clash = true;
      for (const k of keys) out[k] = mine[k];
    }
  };
  const profile = { ...base.profile };
  merge(profile, old.profile, draft.profile, base.profile, ASKED);
  const salary = { ...base.salary };
  const grouped = FIGURES.flat();
  const single = (Object.keys({ ...old.salary, ...draft.salary }) as (keyof SalaryFormState)[]).filter((k) => !grouped.includes(k));
  merge(salary, old.salary, draft.salary, base.salary, [...FIGURES, ...single.map((k) => [k])]);
  const status = { availability: base.availability };
  merge(status, { availability: old.availability }, { availability: draft.availability }, { availability: base.availability }, [["availability"]]);
  return { base, profile, availability: status.availability, salary, clash };
}

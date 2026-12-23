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
import { type Base, baseOf, type Draft, rebase, type Rebased } from "./screeningRebase";

export const SCREENING_PAGE = "candidate.screening_call";

/** What a call asks for the profile, with the version of the candidate it was typed over. */
export interface Asked extends Draft { base: Base }

export interface ScreeningDraft extends CallParts, Asked {}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Nothing asked: all as the profile had it. */
export const nothingAsked = (a: Asked) => a.availability === a.base.availability && same(a.profile, a.base.profile) && same(a.salary, a.base.salary);

/** Nothing typed, spoken, recorded or asked: not kept. */
export const noScreeningDraft = (d: ScreeningDraft) => noCallParts(d) && nothingAsked(d);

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

/** What was asked on a call as kept in its draft, over the version it was typed over; null when none was. */
export function askedOf(d: CallDraftData): Asked | null {
  const base = baseFrom(d.base);
  return base && {
    base,
    profile: { ...base.profile, ...(isDraftObject(d.profile) ? d.profile : {}) },
    availability: typeof d.availability === "string" ? d.availability as Availability : null,
    salary: { ...base.salary, ...(isDraftObject(d.salary) ? d.salary : {}) },
  };
}

/** What was asked on a call, over a newer version of the candidate: all of it as typed (an update call's: updateCall.ts). */
export type Over = (asked: Asked, fresh: Candidate) => Rebased;
export const typedOver: Over = (asked, fresh) => rebase(asked.base, fresh, asked);

/**
 * What was asked, over the candidate as they are now: changed since (a CV uploaded during the call), over their
 * version, unless the same field changed there too.
 */
export function overNow(asked: Asked, candidate: Candidate, over = typedOver): Asked {
  const now = baseOf(candidate);
  if (asked.base.version === now.version && asked.base.salaryVersion === now.salaryVersion) return asked;
  const { clash, ...next } = over(asked, candidate);
  return clash ? asked : next;
}

/** The draft kept for this candidate's screening call, over their version now; null when none. */
export function restoreScreening(candidate: Candidate, may: CallMay, d: CallDraftData | null = readCallDraft(SCREENING_PAGE, candidate.id)): ScreeningDraft | null {
  const asked = d && askedOf(d);
  if (!asked) return null;
  const draft: ScreeningDraft = { ...callPartsOf(d, may), ...asked };
  return noScreeningDraft(draft) ? null : { ...draft, ...overNow(asked, candidate) };
}

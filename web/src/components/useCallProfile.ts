// What a call with a candidate asks for their profile (the notice period and
// salary, and on a screening call the nationality, work authorization and
// work status), for the screening call's form and the update call's: as the
// profile had it and as changed on the call, saved over a version changed
// meanwhile, and the profile's copies on screen refreshed after.
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, type Candidate, unwrap } from "../api/client";
import { activityKey, candidateKey, candidatesKey, notesKey, screeningCallsKey } from "../api/keys";
import { withPayTalk } from "./callSorting";
import type { CandidateFormState } from "./candidateFormState";
import type { SalaryFormState } from "./salaryFormState";
import { baseOf, type Draft, rebase } from "./screeningRebase";
import type { Asked } from "./screeningDraft";

/** What was typed, as it counts over a newer version (an update call's emptied part counts as not typed). */
export type Counts = (asked: Asked) => Draft;
const asTyped: Counts = (a) => a;

export function useCallProfile(candidate: Candidate, start: Asked | null, counts = asTyped) {
  const queryClient = useQueryClient();
  const [base, setBase] = useState(() => start?.base ?? baseOf(candidate));
  const [profile, setProfile] = useState(start?.profile ?? base.profile);
  const [status, setStatus] = useState(start ? start.availability : base.availability); // the work status said on the call
  const [salary, setSalary] = useState(start?.salary ?? base.salary);
  const asked: Asked = { base, profile, availability: status, salary };
  return {
    asked, setStatus,
    change: (patch: Partial<CandidateFormState>) => { setProfile((f) => ({ ...f, ...patch })); },
    /** The salary part's own (ScreeningSalary). */
    set: <K extends keyof SalaryFormState>(key: K, value: SalaryFormState[K]) => { setSalary((f) => ({ ...f, [key]: value })); },
    patch: (value: Partial<SalaryFormState>) => { setSalary((f) => ({ ...f, ...value })); },
    /** A sorted call's talk about pay, into Salary notes (callSorting.ts). */
    addPayTalk: (byKey: Map<string, string>) => {
      setSalary((f) => {
        const salaryNotes = withPayTalk(f.salaryNotes, byKey);
        return salaryNotes === f.salaryNotes || salaryNotes === undefined ? f : { ...f, salaryNotes };
      });
    },
    /** Someone saved first: start again from their version, keeping all that was typed here. */
    reload: (then: () => void) => {
      void queryClient.invalidateQueries({ queryKey: candidateKey(candidate.id) }).then(() => {
        const fresh = queryClient.getQueryData<Candidate>(candidateKey(candidate.id));
        if (fresh) {
          const next = rebase(base, fresh, counts(asked));
          setBase(next.base);
          setProfile(next.profile);
          setStatus(next.availability);
          setSalary(next.salary);
        }
        then();
      });
    },
  };
}

/**
 * Sends what was asked on a call. Changed meanwhile (a CV uploaded during the call fills in their current job):
 * sent again over the newer version, all that was typed kept, unless the same field was changed there too (1.145.0).
 */
export async function sendAsked<D extends Asked, R>(candidateId: string, draft: D, send: (d: D) => Promise<R>, counts = asTyped): Promise<{ res: R; draft: D }> {
  try {
    return { res: await send(draft), draft };
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== "CONFLICT_STALE_VERSION") throw e;
    const fresh = unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId } } }));
    const next = rebase(draft.base, fresh, counts(draft));
    if (next.clash) throw e;
    const over = { ...draft, ...next };
    return { res: await send(over), draft: over };
  }
}

/** Reads again what a call saved on a candidate changes (not waited for). */
export function refreshCalled(queryClient: QueryClient, candidateId: string): void {
  void queryClient.invalidateQueries({ queryKey: candidatesKey });
  void queryClient.invalidateQueries({ queryKey: notesKey("candidate", candidateId) });
  void queryClient.invalidateQueries({ queryKey: activityKey("candidate", candidateId) });
  void queryClient.invalidateQueries({ queryKey: screeningCallsKey(candidateId) });
}

/** For the address of the profile when a later call had set the salary: it says that salary stays (CandidateDetail). */
export const SALARY_KEPT = "?screeningSalary=kept";

// What a call with a candidate asks for their profile (the notice period and
// salary, and on a screening call the nationality, work authorization and
// work status), for the screening call's form and the update call's: as the
// profile had it and as changed on the call, saved over a version changed
// meanwhile (whatever its salary reads: salaryKept.ts), and the profile's
// copies on screen refreshed after.
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, type Candidate, unwrap } from "../api/client";
import { activityKey, candidateKey, candidatesKey, notesKey, screeningCallsKey } from "../api/keys";
import { withPayTalk } from "./callSorting";
import { type KeptSalary, notedLine, settledSalary } from "./salaryKept";
import type { CandidateFormState } from "./candidateFormState";
import type { SalaryFormState } from "./salaryFormState";
import { isUnclear } from "./saveKey";
import { type Asked, typedOver } from "./screeningDraft";
import { type Base, baseOf } from "./screeningRebase";

/** Whether they were changed since the version a call was typed over. */
const newer = (c: Candidate, base: Base) => c.version > base.version || (c.compensation?.version ?? 0) > base.salaryVersion;

/** `follow`: a newer version read while the form is open goes into it at once, what was typed kept over it (not one that clashes: saving then asks first). */
export function useCallProfile(candidate: Candidate, start: Asked | null, over = typedOver, follow = false) {
  const queryClient = useQueryClient();
  const [base, setBase] = useState(() => start?.base ?? baseOf(candidate));
  const [profile, setProfile] = useState(start?.profile ?? base.profile);
  const [status, setStatus] = useState(start ? start.availability : base.availability); // the work status said on the call
  const [salary, setSalary] = useState(start?.salary ?? base.salary);
  const asked: Asked = { base, profile, availability: status, salary };
  const [reloads, setReloads] = useState(0);
  const take = (next: Asked) => {
    setBase(next.base);
    setProfile(next.profile);
    setStatus(next.availability);
    setSalary(next.salary);
  };
  const [seen, setSeen] = useState(candidate);
  if (follow && seen !== candidate) {
    setSeen(candidate);
    const next = newer(candidate, base) ? over(asked, candidate) : null;
    if (next && !next.clash) take(next);
  }
  return {
    asked, setStatus,
    /** How often their version was loaded on asking (the salary part starts afresh). */
    reloads,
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
          take(over(asked, fresh));
          setReloads((n) => n + 1);
        }
        then();
      });
    },
  };
}

/** Which call its salary is given on (null: none, their role does not have it). */
type SalaryOn = "screening" | "update" | null;

/**
 * Sends what was asked on a call, its salary first settled as it stands. Changed meanwhile (a CV uploaded during the
 * call fills in their current job): sent again over the newer version, all that was typed kept, unless the same field
 * was changed there too (1.145.0). `noted`: what is then said of words kept in Salary notes. `put`: the salary as it
 * was sent, for the form, when no answer came: tried again, it is the same call only with the same salary.
 */
export async function sendAsked<D extends Asked, R>(candidateId: string, typed: D, send: (d: D) => Promise<R>,
  { on, put, over = typedOver }: { on: SalaryOn; put: (salary: SalaryFormState) => void; over?: typeof typedOver }): Promise<{ res: R; draft: D; noted: string }> {
  const sent = async (d: D) => {
    const kept: KeptSalary = on ? await settledSalary(d.salary, d.base.salary, on === "update") : { salary: d.salary, noted: [], cut: false };
    const draft = { ...d, salary: kept.salary };
    try {
      return { res: await send(draft), draft, noted: notedLine(kept) };
    } catch (e) {
      if (on && isUnclear(e)) put(kept.salary);
      throw e;
    }
  };
  try {
    return await sent(typed);
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== "CONFLICT_STALE_VERSION") throw e;
    const { clash, ...next } = over(typed, unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId } } })));
    if (clash) throw e;
    return sent({ ...typed, ...next });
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

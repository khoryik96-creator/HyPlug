// A candidate's calls as recorded with what they changed: their screening
// calls and, since 1.257.0, their update calls (told apart by kind), latest
// first, each with the salary given on it for roles that see salaries. One
// read for every place that shows them (each answer with a salary is counted
// as a salary view).
import { useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../api/client";
import { screeningCallsKey } from "../api/keys";
import { callsShowSalary } from "../api/salaryShown";

type Call = Schemas["ScreeningCallSummary"];

export function useCandidateCalls(candidateId: string, enabled = true) {
  return useQuery({
    queryKey: screeningCallsKey(candidateId),
    enabled,
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/screening-calls", {
      params: { path: { candidateId }, query: { includeUpdateCalls: true } },
    })).items,
    refetchOnWindowFocus: (q) => !callsShowSalary(q.state.data),
  });
}

/** Those listed on top of Notes and activity: the screening calls and, for who sees salaries, the update calls a
 *  salary was given on (one without is among the notes below, as every update call is). */
export const listedCalls = (calls: Call[] | undefined, seesSalary: boolean): Call[] =>
  (calls ?? []).filter((c) => c.kind !== "update_call" || (seesSalary && !!c.salarySnapshot));

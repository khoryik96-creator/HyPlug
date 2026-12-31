// What a job's brief is made of (1.308.0): the calls with the client's contacts tagged Job brief, and what is read again
// once one of them is tagged, reworded, chosen for a job or taken off.
import { type QueryClient, useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import { jobBriefsKey, matchesKey, suggestionsKey } from "../../api/keys";

export type BriefCall = Schemas["JobBriefCall"];

const KINDS: ReadonlySet<Schemas["NoteKind"]> = new Set<Schemas["NoteKind"]>(["bd_call", "update_call", "client_meeting"]);

/** Whether a call can be tagged Job brief: a business development call, an update call or a meeting with a client's contact. */
export const mayBeBrief = (subjectType: Schemas["NoteSubjectType"], kind: Schemas["NoteKind"]) => subjectType === "contact" && KINDS.has(kind);

/** The client's calls tagged Job brief, newest first, and which of them the job uses. */
export function useJobBriefs(jobId: string, enabled = true) {
  return useQuery({
    queryKey: jobBriefsKey(jobId), enabled,
    queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}/briefs", { params: { path: { jobId } } })).items,
  });
}

/** The calls the jobs can use, and what is made with those they use: the possible candidates and the scores. */
export const refreshBriefs = (client: QueryClient) =>
  Promise.all([jobBriefsKey(), suggestionsKey, matchesKey].map((queryKey) => client.invalidateQueries({ queryKey })));

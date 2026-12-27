// Adding candidates to an open job: the job search a picker uses, and the add
// itself, one (the candidate's page, beside their CV on the Candidates page, AI search)
// or many at once (the chosen rows, the possible candidates the AI said fit).
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, ApiError, unwrap } from "../api/client";
import { applicationsKey, summaryKey } from "../api/keys";

/** Open jobs whose title matches (the newest when nothing is typed), for a SearchPicker. */
export async function searchOpenJobs(q: string) {
  const jobs = unwrap(await api.GET("/v1/jobs", { params: { query: { ...(q ? { q } : {}), status: "open", limit: 8 } } }));
  return jobs.items.map((j) => ({ id: j.id, name: j.title, detail: j.companyName }));
}

/** Adds the candidate to a job (by id); the boards and the candidate's jobs refresh. */
export function useAddToJob(candidateId: string, onAdded?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (jobId: string) =>
      unwrap(await api.POST("/v1/jobs/{jobId}/applications", { params: { path: { jobId } }, body: { candidateId } })),
    onSuccess: () => {
      onAdded?.();
      void queryClient.invalidateQueries({ queryKey: applicationsKey });
    },
  });
}

/** What adding several to a job did: how many went on, were on it already, or could not be found. */
export interface AddedToJob { added: number; alreadyOn: number; notFound: number }

/** At most this many go in one request (the API's limit). */
const BATCH = 200;

/** Puts candidates on a job at its first stage, as many requests as it takes; those on it already are skipped. */
export async function addManyToJob(jobId: string, candidateIds: string[]): Promise<AddedToJob> {
  const out: AddedToJob = { added: 0, alreadyOn: 0, notFound: 0 };
  const ids = [...new Set(candidateIds)];
  for (let i = 0; i < ids.length; i += BATCH) {
    const done = unwrap(await api.POST("/v1/jobs/{jobId}/applications/batch", {
      params: { path: { jobId } }, body: { candidateIds: ids.slice(i, i + BATCH) },
    }));
    out.added += done.added.length;
    out.alreadyOn += done.alreadyOn.length;
    out.notFound += done.notFound.length;
  }
  return out;
}

/** One candidate added: true, or false when they were on the job already (said, not an error). */
export async function addOneToJob(jobId: string, candidateId: string): Promise<boolean> {
  try {
    unwrap(await api.POST("/v1/jobs/{jobId}/applications", { params: { path: { jobId } }, body: { candidateId } }));
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.code === "APPLICATION_EXISTS") return false;
    throw e;
  }
}

/** "Added 3 · 1 was already on it". */
export function addedText(r: AddedToJob): string {
  const parts: string[] = [];
  const onlyOnIt = r.added === 0 && r.notFound === 0 && r.alreadyOn > 0;
  if (!onlyOnIt) parts.push(`Added ${String(r.added)}`);
  if (onlyOnIt) parts.push(r.alreadyOn === 1 ? "Already on it" : `All ${String(r.alreadyOn)} were already on it`);
  else if (r.alreadyOn > 0) parts.push(r.alreadyOn === 1 ? "1 was already on it" : `${String(r.alreadyOn)} were already on it`);
  if (r.notFound > 0) parts.push(`${String(r.notFound)} could not be found`);
  return parts.join(" · ");
}

/** Adds several to a job ({ jobId, candidateIds }); the boards and the dashboard refresh. */
export function useAddManyToJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ jobId, candidateIds }: { jobId: string; candidateIds: string[] }) => addManyToJob(jobId, candidateIds),
    onSuccess: async () => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: applicationsKey }), queryClient.invalidateQueries({ queryKey: summaryKey })]);
    },
  });
}

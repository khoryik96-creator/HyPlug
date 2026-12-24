import { type MutateOptions, type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, type Candidate, type Schemas, unwrap } from "../api/client";
import { candidateKey, candidatesKey } from "../api/keys";
import { keepSaved } from "../api/keepSaved";

type Change = Pick<Schemas["CandidateUpdate"], "availability" | "workAuthorization" | "specialization" | "skills" | "certifications" | "industrySelections" | "industry"
  | "tags" | "source">;
/** A change worked out on the newest candidate known when it is sent ("add this tag"); null: they have it already. */
type ChangeOnNewest = (newest: Candidate) => Change | null;
/** What to change, and the candidate as shown when it was pressed. */
type Save = { change: Change | ChangeOnNewest; from: Candidate };

/**
 * What this page knows of each candidate: the version each of its own saves
 * started from and the version it made (a second quick change made before the
 * first came back builds on the first; anyone else's change still comes back
 * as a conflict), and the newest one a save or a conflict brought.
 */
type Known = { made: Map<number, number>; newest?: Candidate };
const knownByClient = new WeakMap<QueryClient, Map<string, Known>>();
const newer = (a: Candidate, b?: Candidate) => (b && b.version > a.version ? b : a);

/**
 * Inline changes use the displayed version, just like the full profile form
 * (plus this page's own saves since). One given as a function is worked out on
 * the newest candidate known, and once more by itself when someone changed
 * them meanwhile.
 */
export function useCandidateUpdate(candidate: Candidate) {
  const client = useQueryClient();
  const all = knownByClient.get(client) ?? new Map<string, Known>();
  knownByClient.set(client, all);
  const params = { path: { candidateId: candidate.id } };
  const save = useMutation({
    // One at a time per candidate, so each starts from the one before.
    scope: { id: `candidate-update-${candidate.id}` },
    mutationFn: async ({ change, from }: Save) => {
      const known = all.get(candidate.id) ?? { made: new Map<number, number>() };
      all.set(candidate.id, known);
      const send = async (version: number, body: Change) => {
        const updated = unwrap(await api.PATCH("/v1/candidates/{candidateId}", { params, body: { version, ...body } }));
        known.made.set(version, updated.version);
        known.newest = newer(updated, known.newest);
        return updated;
      };
      if (typeof change !== "function") {
        let version = from.version;
        for (let next = known.made.get(version); next !== undefined && next > version; next = known.made.get(version)) version = next;
        return await send(version, change);
      }
      const on = async (newest: Candidate) => {
        const body = change(newest);
        return body ? await send(newest.version, body) : newest;
      };
      try {
        return await on(newer(newer(from, client.getQueryData<Candidate>(candidateKey(candidate.id))), known.newest));
      } catch (err) {
        if (!(err instanceof ApiError) || err.code !== "CONFLICT_STALE_VERSION") throw err;
        const latest = await api.GET("/v1/candidates/{candidateId}", { params }).then(unwrap).catch(() => null); // not read: the conflict as it was
        if (!latest) throw err;
        known.newest = latest;
        return await on(latest);
      }
    },
    onSuccess: (updated) => {
      void keepSaved(client, candidateKey(candidate.id), updated);
      void client.invalidateQueries({ queryKey: candidatesKey });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "CONFLICT_STALE_VERSION") void client.invalidateQueries({ queryKey: candidateKey(candidate.id) });
    },
  });
  return { ...save, mutate: (change: Save["change"], then?: MutateOptions<Candidate, Error, Save>) => { save.mutate({ change, from: candidate }, then); } };
}

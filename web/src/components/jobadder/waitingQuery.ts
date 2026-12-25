// The Waiting list (1.254.0): what Settings › JobAdder import's tabs share:
// reading it, its words, and changing it (leave out, put back, edit).
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, ApiError, type Schemas, unwrap } from "../../api/client";

export type Entity = Schemas["JobadderWaitingEntity"];
export type WaitingFilter = Schemas["JobadderWaitingBucket"] | "";
/** What a kind's list is narrowed to: contacts by their bucket; companies by the category they go in with (none: without one), and to those without a LinkedIn page. */
export interface Narrow { bucket?: Schemas["JobadderWaitingBucket"]; category?: string; linkedin?: "none" }
/** waiting: what Make live would take. left_out: what someone left out of it. */
export type View = Schemas["JobadderWaitingView"];
/** Records chosen: by their ids, or all that match the search and filters shown (counted by the server, never sent as ids). */
export type Chosen = Pick<Schemas["JobadderWaitingChosen"], "ids" | "match">;
export type Change = Schemas["JobadderWaitingChange"];

/** The page: its codes, what it holds and its runs. */
export const transferKey = ["jobadder", "transfer"] as const;
/** The Waiting list's queries sit under the page's, so refreshing the page refreshes them. */
export const waitingKey = [...transferKey, "waiting"] as const;

/** A page of one kind's waiting (or left out) records: read again after half a minute or a run; let go (signal) when another is asked for. */
export function waitingQuery(entity: Entity, view: View, narrow: Narrow, q: string, after: number) {
  return {
    queryKey: [...waitingKey, entity, view, narrow, q, after] as const,
    staleTime: 30_000,
    queryFn: async ({ signal }: { signal: AbortSignal }) => unwrap(await api.GET("/v1/jobadder/transfer/waiting", {
      signal, params: { query: { entity, ...(view === "left_out" ? { view } : {}), ...narrow, ...(q ? { q } : {}), ...(after ? { after } : {}) } },
    })),
  };
}
/** Whether a waitingQuery's key is of a view: what waits is never shown, dimmed, as what is left out. */
export const ofView = (key: readonly unknown[] | undefined, view: View) => key?.[waitingKey.length + 1] === view;

/** How many wait of each kind and bucket: they come with every page, and this is the Contacts tab's first, read once for all. */
export const useWaitingCounts = () => useQuery(waitingQuery("contacts", "waiting", {}, "", 0));

/** How many of those waiting stay in the archive at a Make live as their company or job is left out (asked for once one is). */
export const useWaitingStaying = (enabled: boolean) => useQuery({
  queryKey: [...waitingKey, "staying"], staleTime: 30_000, enabled,
  queryFn: async () => unwrap(await api.GET("/v1/jobadder/transfer/waiting/staying")),
});

export const recordKey = (id: string) => [...waitingKey, "record", id] as const;

/** The Waiting list read again after a change. One refused: the page too, as a run may have started, or a Make live ended. */
export const reread = (client: QueryClient, error?: unknown) =>
  client.invalidateQueries({ queryKey: error instanceof ApiError ? transferKey : waitingKey });

/** Leave out or put back: done once the list is read again, so the rows go as it is said that they went. */
function useChange<V>(send: (what: V) => Promise<Change>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: send, onSettled: (_, error) => reread(client, error) });
}
export const useLeaveOut = () => useChange(async (body: Schemas["JobadderWaitingChosen"]) =>
  unwrap(await api.POST("/v1/jobadder/transfer/waiting/leave-out", { body })));
export const usePutBack = () => useChange(async (body: Schemas["JobadderPutBack"]) =>
  unwrap(await api.POST("/v1/jobadder/transfer/waiting/put-back", { body })));

export const ENTITY_LABEL: Record<Entity, string> = { companies: "Companies", contacts: "Contacts", jobs: "Jobs", placements: "Placements" };
export const ENTITIES = Object.keys(ENTITY_LABEL) as Entity[];
/** One of them: "contact". */
export const ONE: Record<Entity, string> = { companies: "company", contacts: "contact", jobs: "job", placements: "placement" };

/** "1 contact", "325 contacts". */
export const countOf = (n: number, entity: Entity) => `${n} ${n === 1 ? ONE[entity] : ENTITY_LABEL[entity].toLowerCase()}`;

/** "14 contacts, 2 jobs and 1 placement", without those there are none of. */
export const inWords = (counts: Partial<Record<Entity, number>>, more: string[] = []) => new Intl.ListFormat("en-GB", { type: "conjunction" })
  .format([...ENTITIES.flatMap((e) => (counts[e] ? [countOf(counts[e], e)] : [])), ...more]);

/** While a run is queued or running, nothing here can be changed. */
export const RUN_GOING = "A run is going: changes can be made once it is done.";

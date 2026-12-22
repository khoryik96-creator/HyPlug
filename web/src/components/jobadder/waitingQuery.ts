// The Waiting list (1.254.0): what Settings › JobAdder import's tabs share.
import { useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";

export type Entity = Schemas["JobadderWaitingEntity"];
export type WaitingFilter = Schemas["JobadderWaitingBucket"] | "";

/** The Waiting list's queries sit under the page's, so refreshing the page refreshes them. */
export const waitingKey = ["jobadder", "transfer", "waiting"] as const;

/** A page of one kind's waiting records: read again after half a minute or a run; let go (signal) when another is asked for. */
export function waitingQuery(entity: Entity, bucket: WaitingFilter, q: string, after: number) {
  return {
    queryKey: [...waitingKey, entity, bucket, q, after] as const,
    staleTime: 30_000,
    queryFn: async ({ signal }: { signal: AbortSignal }) => unwrap(await api.GET("/v1/jobadder/transfer/waiting", {
      signal, params: { query: { entity, ...(bucket ? { bucket } : {}), ...(q ? { q } : {}), ...(after ? { after } : {}) } },
    })),
  };
}

/** How many wait of each kind and bucket: they come with every page, and this is the Contacts tab's first, read once for all. */
export const useWaitingCounts = () => useQuery(waitingQuery("contacts", "", "", 0));

export const ENTITY_LABEL: Record<Entity, string> = { companies: "Companies", contacts: "Contacts", jobs: "Jobs", placements: "Placements" };

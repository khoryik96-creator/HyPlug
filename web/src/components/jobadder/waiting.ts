// The Waiting list (1.253.0): what Settings › JobAdder import's tabs share.
import { api, type Schemas, unwrap } from "../../api/client";

export type Entity = Schemas["JobadderWaitingEntity"];
export type WaitingFilter = Schemas["JobadderWaitingBucket"] | "";

/** The Waiting list's queries sit under the page's, so refreshing the page refreshes them. */
export const waitingKey = ["jobadder", "transfer", "waiting"] as const;

/** A page of one kind's waiting records. */
export function waitingQuery(entity: Entity, bucket: WaitingFilter, q: string, after: number) {
  return {
    queryKey: [...waitingKey, entity, bucket, q, after] as const,
    queryFn: async () => unwrap(await api.GET("/v1/jobadder/transfer/waiting", {
      params: { query: { entity, ...(bucket ? { bucket } : {}), ...(q ? { q } : {}), ...(after ? { after } : {}) } },
    })),
  };
}

export const ENTITY_LABEL: Record<Entity, string> = { companies: "Companies", contacts: "Contacts", jobs: "Jobs", placements: "Placements" };

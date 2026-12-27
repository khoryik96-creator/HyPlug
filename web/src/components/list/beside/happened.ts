// What happened with a record lately, read as its own page reads it (the same
// questions to the server, so each is asked once).
import { useQuery } from "@tanstack/react-query";

import { api, type Permission, type Schemas, unwrap } from "../../../api/client";
import { activityKey, stageMovesKey } from "../../../api/keys";
import { actorOf, briefly } from "../../activityText";
import { stageName, useStageCategories } from "../../stages/categories";

export interface Happened { key: string; at: string; who: string; what: string }

/** What was changed on it and, for a candidate, where they moved on their jobs, the latest first (the notes are a list of their own). */
export function useHappened(kind: Schemas["NoteSubjectType"], id: string, permissions: readonly Permission[]) {
  const canChanges = permissions.includes("notes.activity:read"), canMoves = kind === "candidate" && permissions.includes("pipeline:read");
  const changes = useQuery({
    queryKey: activityKey(kind, id),
    queryFn: async () => unwrap(await api.GET("/v1/activity", { params: { query: { entityType: kind, entityId: id } } })),
    enabled: canChanges,
  });
  const moves = useQuery({
    queryKey: stageMovesKey(id),
    queryFn: async () => unwrap(await api.GET("/v1/pipeline/moves", { params: { query: { candidateId: id, limit: 50 } } })),
    enabled: canMoves,
  });
  const cats = useStageCategories(canMoves).data?.items;
  const items: Happened[] = [
    ...(changes.data?.items ?? []).flatMap((a) => {
      const what = briefly(a);
      return what ? [{ key: a.id, at: a.at, who: actorOf(a), what }] : [];
    }),
    ...(moves.data?.items ?? []).map((m) => {
      const job = `${m.jobTitle}, ${m.companyName}`;
      const to = m.toStepName ?? stageName(m.toStage, m.toCategory, cats);
      return { key: m.id, at: m.changedAt, who: m.changedByName ?? "Someone no longer here", what: m.fromStage ? `moved them to ${to} for ${job}` : `added them to ${job}` };
    }),
  ].sort((x, y) => y.at.localeCompare(x.at));
  return { items, ready: (!canChanges || changes.data !== undefined) && (!canMoves || moves.data !== undefined), error: changes.error ?? moves.error };
}

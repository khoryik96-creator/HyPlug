// What the CVs' right side tells of the person open, read as their profile
// reads it (the same questions to the server, so each is asked once): the jobs
// they are on or were on, and what happened with them lately.
import { useQuery } from "@tanstack/react-query";

import { loadApplications } from "../../api/applications";
import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { activityKey, candidateApplicationsKey, stageMovesKey } from "../../api/keys";
import { actorOf, describe } from "../../components/activityText";
import { stageName, useStageCategories } from "../../components/stages/categories";
import { liveApplications } from "../../components/whereNowRules";

type Application = Schemas["Application"];

/** Their jobs: those they are on now, furthest along first, and those that are over, the latest first. */
export function useTheirJobs(candidateId: string, permissions: readonly Permission[]) {
  const can = permissions.includes("pipeline:read");
  const read = useQuery({
    queryKey: candidateApplicationsKey(candidateId),
    queryFn: ({ signal }) => loadApplications("candidate", candidateId, signal),
    enabled: can,
  });
  const all: Application[] = read.data?.items ?? [];
  const live = liveApplications(all);
  return {
    live, over: all.filter((a) => !live.includes(a)).sort((x, y) => y.stageChangedAt.localeCompare(x.stageChangedAt)),
    ready: read.data !== undefined, error: read.error,
    cats: useStageCategories(can).data?.items,
  };
}

export interface Happened { key: string; at: string; who: string; what: string }

/** What was changed on them and where they moved on their jobs, the latest first (their notes are a list of their own). */
export function useHappened(candidateId: string, permissions: readonly Permission[]) {
  const canChanges = permissions.includes("notes.activity:read"), canMoves = permissions.includes("pipeline:read");
  const changes = useQuery({
    queryKey: activityKey("candidate", candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/activity", { params: { query: { entityType: "candidate", entityId: candidateId } } })),
    enabled: canChanges,
  });
  const moves = useQuery({
    queryKey: stageMovesKey(candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/pipeline/moves", { params: { query: { candidateId, limit: 50 } } })),
    enabled: canMoves,
  });
  const cats = useStageCategories(canMoves).data?.items;
  const items: Happened[] = [
    ...(changes.data?.items ?? []).flatMap((a) => {
      const what = describe(a);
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

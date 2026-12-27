// The jobs the person open is or was on, read as their profile reads them (the
// same question to the server, so it is asked once).
import { useQuery } from "@tanstack/react-query";

import { loadApplications } from "../../api/applications";
import type { Permission, Schemas } from "../../api/client";
import { candidateApplicationsKey } from "../../api/keys";
import { useStageCategories } from "../../components/stages/categories";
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

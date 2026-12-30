// Reading the files kept with a contact, a job or a placement (1.303.0), and
// who may: the record's own permission too, and for a placement those of its
// salary and fee, which its files show.
import { useQuery } from "@tanstack/react-query";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { placementFileCountsKey, recordFilesKey } from "../api/keys";

export type RecordKind = Schemas["AttachmentSubjectType"];

const SEES: Record<RecordKind, Permission[]> = {
  contact: ["contacts:read"], job: ["jobs:read"], placement: ["placements:read", "placements.fees:read", "candidates.compensation:read"],
};

export const seesFilesOf = (of: RecordKind, permissions: Permission[]) => ["attachments:read" as const, ...SEES[of]].every((p) => permissions.includes(p));

export const useRecordFiles = (of: RecordKind, id: string, enabled: boolean) => useQuery({
  queryKey: recordFilesKey(of, id),
  queryFn: async () => unwrap(await api.GET("/v1/attachments", { params: { query: { subjectType: of, subjectId: id } } })).items,
  enabled,
});

/** How many files each placement has, for those who see them. */
export function usePlacementFileCounts(permissions: Permission[]): Map<string, number> | null {
  const sees = seesFilesOf("placement", permissions);
  const counts = useQuery({
    queryKey: placementFileCountsKey,
    queryFn: async () => new Map(unwrap(await api.GET("/v1/attachments/placement-counts")).items.map((c) => [c.subjectId, c.files])),
    enabled: sees,
  });
  return sees ? counts.data ?? null : null;
}

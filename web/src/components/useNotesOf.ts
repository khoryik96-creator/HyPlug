import { useQuery } from "@tanstack/react-query";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { notesKey } from "../api/keys";

/** The notes on a record, as the viewer may read them (nothing without the permission). */
export function useNotesOf(subjectType: Schemas["NoteSubjectType"], subjectId: string, permissions: readonly Permission[]) {
  return useQuery({
    queryKey: notesKey(subjectType, subjectId),
    queryFn: async () => unwrap(await api.GET("/v1/notes", { params: { query: { subjectType, subjectId } } })),
    enabled: permissions.includes("notes:read"),
  });
}

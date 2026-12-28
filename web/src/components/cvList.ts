// A candidate's CVs as every place that shows one reads them: the list (the
// PDF copy of a Word file still being made is followed), that copy asked for
// where there is none, and a file as it looks, kept a while so that going back
// to it shows it at once.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { api, type Document, unwrap } from "../api/client";
import { fetchFile, previewOf } from "../api/files";
import { withReferencesKey } from "./referenceFiles";

/** Their CVs; withReferences: the referees' files too (CV and files). */
export const cvListQuery = (candidateId: string, withReferences = false) => ({
  queryKey: withReferences ? withReferencesKey(candidateId) : (["documents", candidateId] as const),
  queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/documents",
    { params: { path: { candidateId }, query: withReferences ? { references: true } : {} } })).items,
  // Follow a Word file's preview still being made.
  refetchInterval: (q: { state: { data?: Document[] } }): number | false => (q.state.data?.some((d) => d.pdfStatus === "queued") ? 3000 : false),
});

/** A CV as it looks (a PDF or a picture, or a Word file's PDF copy); not fetched while it has nothing to show. */
export const cvFileQuery = (doc: Document | undefined) => {
  const view = doc ? previewOf(doc.id, doc.contentType, doc.pdfStatus) : null;
  return {
    // Edited, or its PDF copy made again, it is another file at the same address. A PDF or a picture itself is
    // the same one until its content changes: renamed or made the main CV, it stays open where it was read.
    queryKey: ["cv-file", doc?.id, doc?.sha256, view?.path.endsWith("/file") ? null : doc?.updatedAt, view?.path] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchFile(view?.path ?? "", view?.type ?? "", signal),
    enabled: view !== null,
    staleTime: "static" as const, // this file stays as it is, whatever else is read again (after a merge, all is)
    gcTime: 2 * 60_000, // each may be some megabytes
  };
};

const WORD = new Set(["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword"]);

/** A Word CV from before previews began gets its PDF copy made, once. */
export function usePdfCopy(candidateId: string, doc: Document | undefined) {
  const queryClient = useQueryClient();
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!doc || !WORD.has(doc.contentType) || doc.pdfStatus !== null || asked.current.has(doc.id)) return;
    asked.current.add(doc.id);
    void api.POST("/v1/documents/{documentId}/pdf", { params: { path: { documentId: doc.id } } })
      .then(() => queryClient.invalidateQueries({ queryKey: ["documents", candidateId] }));
  }, [doc, candidateId, queryClient]);
}

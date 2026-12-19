// Deleting a file on CV and files: a formatted CV (its Word and PDF files), or
// a referee's file kept with a reference check (1.158.0: the check stays,
// showing the file as removed). The candidate's own CVs go to the Bin instead.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, type Document, unwrap } from "../api/client";
import { activityKey, notesKey } from "../api/keys";
import { isReferenceFile } from "./referenceFiles";

// A CV the candidate sent, tagged formatted since (1.228.0), is still theirs to keep.
export const mayDelete = (d: Document) => (d.source === "formatted" && d.uploadedAs === "formatted") || isReferenceFile(d);

export const deleteLabel = (d: Document) => (isReferenceFile(d) ? "Delete this reference file" : "Delete this formatted CV");

export const deleteQuestion = (d: Document) => (isReferenceFile(d)
  ? `Delete the reference file "${d.fileName}"? Its reference check stays, showing the file as removed; this cannot be undone.`
  : `Delete the formatted CV "${d.fileName}"? Its Word and PDF files go too; this cannot be undone.`);

export function useDeleteDocument(candidateId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (d: Document) => { unwrap(await api.DELETE("/v1/documents/{documentId}", { params: { path: { documentId: d.id } } })); },
    onSuccess: async (_, d) => {
      await queryClient.invalidateQueries({ queryKey: ["documents", candidateId] });
      if (isReferenceFile(d)) await refreshItsNote(queryClient, candidateId);
    },
  });
}

// A reference file deleted or moved to the Bin: its note says "file removed"
// at once (not open and download links that lead nowhere).
async function refreshItsNote(queryClient: ReturnType<typeof useQueryClient>, candidateId: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: notesKey("candidate", candidateId) }),
    queryClient.invalidateQueries({ queryKey: activityKey("candidate", candidateId) }),
  ]);
}

/** Moving a file on CV and files to the Bin (for 30 days). */
export function useBinDocument(candidateId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (d: Document) => unwrap(await api.POST("/v1/bin", { body: { kind: "document", id: d.id } })),
    onSuccess: async (_, d) => {
      await queryClient.invalidateQueries({ queryKey: ["documents", candidateId] });
      await queryClient.invalidateQueries({ queryKey: ["bin"] });
      if (isReferenceFile(d)) await refreshItsNote(queryClient, candidateId);
    },
  });
}

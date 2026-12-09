// Deleting a file on CV and files: a formatted CV (its Word and PDF files), or
// a referee's file kept with a reference check (1.157.0: the check stays,
// showing the file as removed). The candidate's own CVs go to the Bin instead.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, type Document, unwrap } from "../api/client";
import { notesKey } from "../api/keys";
import { isReferenceFile } from "./referenceFiles";

export const mayDelete = (d: Document) => d.source === "formatted" || isReferenceFile(d);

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
      if (isReferenceFile(d)) await queryClient.invalidateQueries({ queryKey: notesKey("candidate", candidateId) }); // its note: "file removed"
    },
  });
}

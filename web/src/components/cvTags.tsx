// Tagging a candidate's CVs (1.228.0), from a CV's ⋯ menu on CV and files:
// the main CV (shown first and opened by default; the first of theirs is it
// by itself, 1.303.0), and moving a CV between the candidate's own and
// formatted (a formatted CV uploaded as theirs, say).
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, type Document, type Schemas, unwrap } from "../api/client";
import { withReferencesKey } from "./referenceFiles";

type Tag = Schemas["DocumentTag"];

export function useTagDocument(candidateId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ d, tag }: { d: Document; tag: Tag }) =>
      unwrap(await api.PATCH("/v1/documents/{documentId}", { params: { path: { documentId: d.id } }, body: tag })),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["documents", candidateId] }),
      queryClient.invalidateQueries({ queryKey: withReferencesKey(candidateId) }),
    ]),
  });
}

/** What a formatted CV goes back to as the candidate's own: what it was when added, or their CV. */
const theirs = (d: Document): Schemas["CvSource"] =>
  d.uploadedAs === "formatted" || d.uploadedAs === "reference" ? "original" : d.uploadedAs;

/** The ⋯ menu's tagging items for a CV. */
export function TagItems({ d, busy, onTag }: { d: Document; busy: boolean; onTag: (tag: Tag) => void }) {
  const close = (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.closest("details")?.removeAttribute("open"); };
  return <>
    <button type="button" role="menuitem" disabled={busy} onClick={(e) => { close(e); onTag({ main: !d.main }); }}>
      {d.main ? "No longer the main CV" : "Make this the main CV"}
    </button>
    <button type="button" role="menuitem" disabled={busy}
      onClick={(e) => { close(e); onTag({ source: d.source === "formatted" ? theirs(d) : "formatted" }); }}>
      {d.source === "formatted" ? "Tag as the candidate's own CV" : "Tag as a formatted CV"}
    </button>
  </>;
}

/** A group's CVs with the main one first. */
export const mainFirst = (docs: Document[]) => [...docs].sort((a, b) => Number(b.main) - Number(a.main));

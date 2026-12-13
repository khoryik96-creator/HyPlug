// Undo merge (1.192.0): a merge of two candidates can be undone for 30 days,
// from the kept candidate's history and from Settings › Merged candidates.
// The duplicate comes back with their own CVs, notes, jobs and links; the
// server refuses, saying why, when something changed since.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { type ActivityEntry, api, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";

export type MergeRecord = Schemas["CandidateMergeRecord"];

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
/** A date as the merges list says it: 12 Jan 2027. */
export const mergeDay = (at: string) => day.format(new Date(at));

/** The merges that can still be undone: into one candidate, or all (Settings). None without candidates:merge. */
export function useUndoableMerges(candidateId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["candidate-merges", candidateId ?? "all"],
    queryFn: async () => unwrap(await api.GET("/v1/candidate-merges", { params: { query: candidateId ? { candidateId } : {} } })).items,
    enabled,
  });
}

/** "Undo merge", asked first. onUndone gets the duplicate back. */
export function UndoMerge({ merge, onUndone }: { merge: MergeRecord; onUndone?: (duplicateId: string) => void }) {
  const queryClient = useQueryClient();
  const undo = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/candidate-merges/{mergeId}/undo", { params: { path: { mergeId: merge.id } } })),
    onSuccess: async (r) => {
      onUndone?.(r.duplicateId);
      await queryClient.invalidateQueries(); // both candidates, their CVs, jobs, notes and the lists changed
    },
  });
  const ask = () => {
    const dup = merge.duplicateName;
    if (window.confirm(`Undo the merge of ${dup} into ${merge.keptName}? ${dup} comes back with their own CVs, notes, jobs and links, and what the merge filled in on ${merge.keptName} is emptied again.`)) {
      undo.mutate();
    }
  };
  return (
    <div className="undo-merge">
      <button type="button" className="doc-btn" disabled={undo.isPending} onClick={ask}>{undo.isPending ? "Undoing…" : "Undo merge"}</button>
      <ErrorMessage error={undo.error} />
    </div>
  );
}

/**
 * What a change in a candidate's history offers: "Undo merge" on a merge
 * that can still be undone; once undone, a link to the duplicate back.
 */
export function mergeAction(entry: Pick<ActivityEntry, "action" | "changes">, undoable: readonly MergeRecord[] | undefined): ReactNode {
  const id = (v: unknown) => (typeof v === "string" ? v : "");
  if (entry.action === "candidate.merged") {
    const merge = undoable?.find((m) => m.id === id(entry.changes.mergeId));
    return merge ? <UndoMerge merge={merge} /> : null;
  }
  if (entry.action === "candidate.merge_undone" && id(entry.changes.duplicateId)) {
    return <a className="small" href={`#/candidates/${id(entry.changes.duplicateId)}`}>Open them</a>;
  }
  return null;
}

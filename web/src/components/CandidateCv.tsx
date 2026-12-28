// The candidate's CV, shown on their page: the newest one they sent, as it
// looks (a PDF, or a Word file's PDF copy), with their other CVs to pick from.
import { useQuery } from "@tanstack/react-query";
import { type CSSProperties, useState, type ReactNode } from "react";

import { cvListQuery, usePdfCopy } from "./cvList";
import { CvPane, latestCv, useDocument } from "./CvPane";
import { ErrorMessage } from "./ErrorMessage";
import { useUnderBars } from "./useUnderBars";

/**
 * highlight: a boolean search whose words to mark (opened from the search's results), until onStopMarking.
 * empty: what to show when the candidate has no CV (nothing by default).
 */
export function CandidateCv({ candidateId, highlight = "", onStopMarking, selectedId, actions, toolbar, unified = false, empty = null, withReferences = false }: {
  candidateId: string; highlight?: string; onStopMarking?: () => void; selectedId?: string; actions?: ReactNode;
  toolbar?: { target: HTMLElement | null; details: ReactNode }; unified?: boolean; empty?: ReactNode;
  /** Reference files too (CV and files: one may be the file shown). */
  withReferences?: boolean;
}) {
  const docs = useQuery(cvListQuery(candidateId, withReferences));
  const [picked, setPicked] = useState<string | undefined>();
  const bars = useUnderBars(); // beside a review of its details it stays in view under them
  const list = docs.data ?? [];
  const selected = selectedId ?? (list.some(d => d.id === picked) ? picked : latestCv(list)?.id);
  const fromList = list.find((d) => d.id === selected);
  const doc = useDocument(selected);
  usePdfCopy(candidateId, fromList);
  if (docs.error || doc.error) return <ErrorMessage error={docs.error ?? doc.error} />;
  if (list.length === 0) return docs.data ? empty : null; // no CV yet: on their page, the documents panel below takes one
  // The list knows when a preview is ready; the document itself has the text.
  const shown = doc.data && fromList ? { ...doc.data, pdfStatus: fromList.pdfStatus } : doc.data;
  return (
    <div className="candidate-cv" style={bars === null ? undefined : { "--under-bars": `${String(bars)}px` } as CSSProperties}>
      <CvPane title={unified ? undefined : "CV"} unified={unified} actions={actions} toolbar={toolbar} docs={list} doc={shown}
        selected={selected} onSelect={setPicked} highlight={highlight} onStopMarking={onStopMarking} />
    </div>
  );
}

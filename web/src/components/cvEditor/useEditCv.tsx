// The ✎ on a formatted CV, the editor it opens, and what it says when the CV
// was formatted before HyPlug kept what it says (format it again to edit it).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Document, type Schemas, unwrap } from "../../api/client";
import { CloseIcon, EditIcon, IconButton } from "../ActionIcons";
import { studioCvsKey } from "../FormatCv";
import { ErrorMessage } from "../ErrorMessage";
import { CvEditor } from "./CvEditor";

export function useEditCv({ candidateId, runs, onSaved, onFormatAgain }: {
  candidateId: string; runs: Schemas["StudioCv"][]; onSaved: (documentId: string) => void; onFormatAgain: () => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  // The run that made this CV: among the latest, or else looked up by the CV (one formatted long ago).
  const open = async (doc: Document) => {
    setProblem(null);
    let run = runs.find((r) => r.documentId === doc.id);
    if (!run) {
      try {
        run = unwrap(await api.GET("/v1/candidates/{candidateId}/studio-cvs", {
          params: { path: { candidateId }, query: { documentId: doc.id } },
        })).items[0];
      } catch (e) { setProblem(e); return; }
    }
    if (run?.editable) setEditing(run.id); else setHint(doc.id);
  };
  const button = (doc: Document) => <IconButton label="Edit this CV" icon={<EditIcon />} onClick={() => { void open(doc); }} />;
  const panels = (selectedId: string | undefined) => <>
    <ErrorMessage error={problem} />
    {hint !== null && hint === selectedId && <div className="edit-hint" role="status">
      <span>Formatted before editing came in: format it again to edit it.</span>
      <button type="button" className="doc-btn" onClick={() => { setHint(null); onFormatAgain(); }}>Format again</button>
      <IconButton label="Close" icon={<CloseIcon />} onClick={() => { setHint(null); }} />
    </div>}
    {editing && <CvEditor studioCvId={editing} onClose={() => { setEditing(null); }} onSaved={(documentId) => {
      setEditing(null);
      onSaved(documentId);
      void queryClient.invalidateQueries({ queryKey: ["documents", candidateId] });
      void queryClient.invalidateQueries({ queryKey: studioCvsKey(candidateId) });
    }} />}
  </>;
  return { button, panels };
}

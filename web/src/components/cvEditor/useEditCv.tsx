// The ✎ on a formatted CV, the editor it opens, and what it says when the CV
// was formatted before HyPlug kept what it says (format it again to edit it).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { Document, Schemas } from "../../api/client";
import { CloseIcon, EditIcon, IconButton } from "../ActionIcons";
import { studioCvsKey } from "../FormatCv";
import { CvEditor } from "./CvEditor";

export function useEditCv({ candidateId, runs, onSaved, onFormatAgain }: {
  candidateId: string; runs: Schemas["StudioCv"][]; onSaved: (documentId: string) => void; onFormatAgain: () => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const button = (doc: Document) => <IconButton label="Edit this CV" icon={<EditIcon />} onClick={() => {
    const run = runs.find((r) => r.documentId === doc.id);
    if (run?.editable) setEditing(run.id); else setHint(doc.id);
  }} />;
  const panels = (selectedId: string | undefined) => <>
    {hint !== null && hint === selectedId && <div className="notice small edit-hint" role="status">
      This CV was formatted before HyPlug kept what it says. Format it again (it can replace this one), then edit it.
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

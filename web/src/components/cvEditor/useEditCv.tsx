// The ✎ on a formatted CV, the editor it opens, and what it says when the CV
// was formatted before HyPlug kept what it says (format it again to edit it).
// With the Word-like editor on the server, ✎ opens the Word file in it, for
// any formatted CV that is a .docx: one HyPlug made, or one uploaded (1.238.0;
// one that is not says why).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Document, type Schemas, unwrap } from "../../api/client";
import { CloseIcon, EditIcon, IconButton } from "../ActionIcons";
import { studioCvsKey } from "../FormatCv";
import { ErrorMessage } from "../ErrorMessage";
import { CvEditor } from "./CvEditor";
import { OfficeEditor, OfficeSaving, useOfficeEditing } from "./OfficeEditor";

export function useEditCv({ candidateId, runs, canEdit, onSaved, onFormatAgain }: {
  candidateId: string; runs: Schemas["StudioCv"][]; canEdit: boolean; onSaved: (documentId: string) => void; onFormatAgain: () => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const office = useOfficeEditing(canEdit);
  const [inOffice, setInOffice] = useState<Document | null>(null);
  const [closed, setClosed] = useState<{ doc: Document; key: string } | null>(null); // closed in the editor: how its save went
  // The run that made this CV: among the latest, or else looked up by the CV (one formatted long ago).
  const open = async (doc: Document) => {
    setProblem(null);
    const inWord = office.isSuccess ? office.data : (await office.refetch()).data; // asked before it was known
    if (inWord) { setClosed(null); setInOffice(doc); return; }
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
  // Not while an edit in the Word editor is being saved: the next opens on the saved CV.
  const button = (doc: Document) => <IconButton label="Edit this CV" icon={<EditIcon />} disabled={closed?.doc.id === doc.id} onClick={() => { void open(doc); }} />;
  const panels = (selectedId: string | undefined) => <>
    <ErrorMessage error={problem} />
    {inOffice && <OfficeEditor doc={inOffice} onClose={(opened, now, key) => { if (opened) setClosed({ doc: now, key }); setInOffice(null); }} />}
    {closed && <OfficeSaving key={`${closed.doc.id}:${closed.key}`} documentId={closed.doc.id} editKey={closed.key} candidateId={candidateId} onSaved={onSaved}
      onOpenAgain={() => { setInOffice(closed.doc); setClosed(null); }} onDone={() => { setClosed(null); }} />}
    {hint !== null && hint === selectedId && <div className="edit-hint" role="status">
      <span>This CV cannot be edited on its page (uploaded, formatted before editing came in, made from a Word template, or edited as a Word file): format it again with CV Studio to edit it here.</span>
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

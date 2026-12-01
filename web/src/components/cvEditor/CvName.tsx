// A formatted CV's name in its editor's bar, renamed in place: the Word file's
// name, as it is downloaded and attached. The pencil opens a field (Enter or
// the tick saves, Escape keeps the name it had); a blind CV's name may not
// show the candidate, which the server checks.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, unwrap } from "../../api/client";
import { CheckIcon, CloseIcon, EditIcon, IconButton } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";

const EXTENSION = /\.[^. ]+$/;

export function CvName({ documentId, candidateId, name, blind, onRenamed }: {
  documentId: string; candidateId: string; name: string; blind: boolean;
  onRenamed: (fileName: string) => void;
}) {
  const queryClient = useQueryClient();
  const [typed, setTyped] = useState<string | null>(null);
  const rename = useMutation({
    mutationFn: async (fileName: string) =>
      unwrap(await api.PUT("/v1/formatted-cvs/{documentId}/name", { params: { path: { documentId } }, body: { fileName } })).fileName,
    onSuccess: async (saved) => {
      setTyped(null);
      onRenamed(saved);
      // The candidate's list, and the CV itself where it is shown and downloaded from (its pane).
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["documents", candidateId] }),
        queryClient.invalidateQueries({ queryKey: ["document", documentId] })]);
    },
  });
  const extension = EXTENSION.exec(name)?.[0] ?? ".docx"; // a formatted CV uploaded as a PDF stays one
  const save = () => { if (typed !== null && typed.trim()) rename.mutate(typed); };
  if (typed === null) {
    return (
      <div className="cv-editor-name">
        <strong>{name}</strong>{blind && <span className="chip cv-blind">Blind</span>}
        <IconButton label="Rename the CV" tip="Rename" icon={<EditIcon />} onClick={() => { rename.reset(); setTyped(name.replace(EXTENSION, "")); }} />
      </div>
    );
  }
  return (
    // Escape anywhere in the field (its buttons too) keeps the name, never closes the editor.
    <div className="cv-editor-name cv-rename" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setTyped(null); } }}>
      <input aria-label="The CV's name" value={typed} maxLength={195} autoFocus disabled={rename.isPending}
        onChange={(e) => { setTyped(e.target.value); }}
        onKeyDown={(e) => {
          // Not the Enter that picks a character in an input method (Chinese, Japanese…).
          if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); save(); }
        }} />
      <span className="muted small">{extension}</span>
      <IconButton label="Save the name" tip="Save" icon={<CheckIcon />} className="icon-done" disabled={rename.isPending || !typed.trim()} onClick={save} />
      <IconButton label="Keep the name it had" tip="Cancel" icon={<CloseIcon />} disabled={rename.isPending} onClick={() => { setTyped(null); }} />
      <ErrorMessage error={rename.error} />
    </div>
  );
}

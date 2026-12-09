// The file a reference check was recorded from (1.157.0), shown with its note:
// open it on the candidate's CV and files, or download it; "file removed" once
// it was deleted or moved to the Bin there (the note stays as it is).
import { useMutation } from "@tanstack/react-query";

import type { Schemas } from "../api/client";
import { downloadDocument } from "../api/files";
import { FileIcon } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";
import "./reference-files.css";

export function NoteFile({ note }: { note: Schemas["Note"] }) {
  const file = note.file;
  const download = useMutation({
    mutationFn: () => downloadDocument({ id: file?.documentId ?? "", contentType: "application/octet-stream", fileName: file?.fileName ?? "file" }),
  });
  if (!file) return null;
  if (!file.available) {
    return (
      <p className="note-file removed" aria-label="The referee's file">
        <FileIcon /> <span className="note-file-name">{file.fileName}</span> <span>File removed from CV and files</span>
      </p>
    );
  }
  return (
    <div className="note-file" aria-label="The referee's file">
      <FileIcon />
      <span className="note-file-name">{file.fileName}</span>
      <span className="note-file-actions">
        <a className="doc-btn" href={`#/candidates/${note.subjectId}?tab=cv&doc=${file.documentId}`}>Open in CV and files</a>
        <button type="button" className="doc-btn" disabled={download.isPending} onClick={() => { download.mutate(); }}>Download</button>
      </span>
      <ErrorMessage error={download.error} />
    </div>
  );
}

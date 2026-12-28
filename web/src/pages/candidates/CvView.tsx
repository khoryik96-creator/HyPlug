// The CV read beside the list, as it looks: its own pages, or the picture it
// is. A Word file without its PDF copy yet shows its text, and so does any CV
// when asked. Give it a new key for a new file.
import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";

import type { Document } from "../../api/client";
import { previewOf } from "../../api/files";
import { CvPages, type Marks } from "../../components/cvPages/CvPages";
import { Marked } from "../../components/cvMarking";
import { isImage, isWord, Original, useDocument } from "../../components/CvPane";
import { ErrorMessage } from "../../components/ErrorMessage";
import { notShown } from "../../fileShown";
import { checkForNewVersion, isLoadFailure } from "../../newVersion";
import { useFileAddress } from "./useFileAddress";

export function CvView({ doc, name, file, asText, marks, onStopMarking, ...pages }: {
  doc: Document;
  /** Whose it is. */
  name: string;
  /** The CV as it looks (cvFileQuery). */
  file: UseQueryResult<Blob>;
  asText: boolean;
  /** The search whose words are marked in its text ("" for none); on its pages they are given as `words`. */
  marks: string;
  onStopMarking: () => void;
  zoom: number | null;
  most: number;
  words: readonly string[];
  at: number;
  asked: number;
  onPages: (count: number) => void;
  onMarks: (marks: Marks) => void;
  onZoom: (zoom: number) => void;
}) {
  // It could not be drawn here (a password on it, a page part gone after an update): the browser's own viewer shows it.
  const [failed, setFailed] = useState(false);
  const view = previewOf(doc.id, doc.contentType, doc.pdfStatus);
  if (asText || !view) return isImage(doc) && !asText ? <p className="cvs-says">{notShown(doc.contentType)}</p> : <CvText doc={doc} name={name} marks={marks} onStopMarking={onStopMarking} />;
  if (file.error && !file.data) return <div className="cvs-says"><ErrorMessage error={file.error} /></div>;
  if (!file.data) return <div className="cvs-blank" role="status" aria-busy="true"><span className="visually-hidden">Opening the CV…</span></div>;
  if (view.type !== "application/pdf") return <Picture file={file.data} name={name} />;
  if (failed) return <div className="cvs-theirs"><Original doc={doc} /></div>;
  return <CvPages file={file.data} title={`CV of ${name}`} {...pages} onFail={(e) => {
    if (isLoadFailure(e)) void checkForNewVersion();
    setFailed(true);
  }} />;
}

function Picture({ file, name }: { file: Blob; name: string }) {
  const address = useFileAddress(file, "src");
  return <div className="cvs-picture" role="group" aria-label="The picture of the CV" tabIndex={0}><img ref={address} alt={`CV of ${name}`} /></div>;
}

/** Its words as they were read, those searched for marked. */
function CvText({ doc, name, marks, onStopMarking }: { doc: Document; name: string; marks: string; onStopMarking: () => void }) {
  const full = useDocument(doc.id);
  return (
    <div className="cvs-text" role="document" aria-label={`Text of the CV of ${name}`} tabIndex={0}>
      {doc.pdfStatus === "queued" && <p className="muted small" role="status">Making a preview of the Word file… its text meanwhile:</p>}
      {doc.pdfStatus === "failed" && isWord(doc) && <p className="muted small">No preview of this Word file could be made, so this is its text. Download the Word file to see it as it looks.</p>}
      <ErrorMessage error={full.error} />
      {full.data && (marks
        ? <Marked key={marks} doc={full.data} boolean={marks} onClear={onStopMarking} />
        : <pre className="extracted">{full.data.extractedText ?? full.data.errorMessage ?? "No text has been read from this file yet."}</pre>)}
    </div>
  );
}

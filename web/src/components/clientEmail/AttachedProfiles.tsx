// The CVs going with an email about several candidates (each one's profile,
// chosen under Candidates and CVs), listed with the email's attachments by
// name: a click opens it to check before sending (1.142.0).
import { useState } from "react";

import type { Document } from "../../api/client";
import { downloadDocument, downloadDocumentPdf, pdfName } from "../../api/files";
import { PaperclipIcon } from "../ActionIcons";
import { FileViewer } from "../FileViewer";

/** One candidate's CV on the email: the document, and whether its PDF copy is what goes. */
export type AttachedProfile = { who: string; doc: Document; asPdf: boolean };

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 1024 * 1024 ? 2 : 1)} MB`;

/** What goes, as the recipient gets it: a Word file's PDF copy is named as a PDF. */
export function sentName({ doc, asPdf }: AttachedProfile): string {
  return asPdf ? pdfName(doc.fileName) : doc.fileName;
}

/** Where it is seen in the app: the PDF itself, or a Word file's PDF copy once made (else nothing to show). */
function preview({ doc, asPdf }: AttachedProfile): { path: string; type: string } | null {
  if (!asPdf && doc.contentType === "application/pdf") return { path: `/v1/documents/${doc.id}/file`, type: doc.contentType };
  if (!asPdf && doc.contentType.startsWith("image/")) return { path: `/v1/documents/${doc.id}/file`, type: doc.contentType };
  return doc.pdfStatus === "ready" ? { path: `/v1/documents/${doc.id}/pdf`, type: "application/pdf" } : null;
}

export function AttachedProfiles({ profiles }: { profiles: AttachedProfile[] }) {
  const [viewing, setViewing] = useState<AttachedProfile | null>(null);
  if (profiles.length === 0) return null;
  const shown = viewing && preview(viewing);
  const download = (p: AttachedProfile) => { void (p.asPdf ? downloadDocumentPdf(p.doc) : downloadDocument(p.doc)); };
  return (
    <>
      <ul className="file-chips" aria-label="Candidates' CVs attached">
        {profiles.map((p) => (
          <li key={`${p.doc.id}:${String(p.asPdf)}`} className="file-chip">
            <PaperclipIcon />
            <button type="button" className="link file-chip-open" title={preview(p) ? "Open to check it" : "Download to check it (no preview of this file)"}
              onClick={() => { if (preview(p)) setViewing(p); else download(p); }}>
              {p.who}: {sentName(p)}
            </button>
            <span className="muted">({mb(p.doc.sizeBytes)})</span>
          </li>
        ))}
      </ul>
      {viewing && shown && (
        <FileViewer title={`${viewing.who}: ${sentName(viewing)}`} path={shown.path} type={shown.type}
          actions={<button type="button" onClick={() => { download(viewing); }}>Download</button>}
          onClose={() => { setViewing(null); }} />
      )}
    </>
  );
}

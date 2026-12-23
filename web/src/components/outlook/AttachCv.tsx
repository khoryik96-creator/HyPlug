// Candidate CV choices share the Word and PDF variants used by client email.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Schemas, unwrap } from "../../api/client";
import { fetchDocumentFile, fetchDocumentPdf, pdfName } from "../../api/files";
import { choiceKey, profilesOf } from "../clientEmail/shortlistHtml";
import { ErrorMessage } from "../ErrorMessage";
import { CvContactWarnings } from "../shortlists/CvContactWarnings";

/** Where an attached CV is seen in the app: HyPlug's own copy (its PDF), by the attachment's name. */
export interface AttachedCvView { fileName: string; path: string }
export type AttachCandidateCv = (loadFile: () => Promise<File>, view: AttachedCvView | null) => void;

/** The attachment's name, and where it is seen: a PDF as it is, a Word CV's PDF copy once made. */
export function attachedCv(doc: Schemas["Document"], asPdf: boolean): { fileName: string; view: string | null } {
  if (asPdf) return { fileName: pdfName(doc.fileName), view: `/v1/documents/${doc.id}/pdf` };
  if (doc.contentType === "application/pdf") return { fileName: doc.fileName, view: `/v1/documents/${doc.id}/file` };
  return { fileName: doc.fileName, view: doc.pdfStatus === "ready" ? `/v1/documents/${doc.id}/pdf` : null };
}

/** Their CVs to attach; once one is attached, the menu shows it (1.142.0), not "Attach CV…" again. */
export function AttachCv({ candidateId, name, onAttach }: { candidateId: string; name: string; onAttach: AttachCandidateCv }) {
  const [attached, setAttached] = useState("");
  const docs = useQuery({
    queryKey: ["documents", candidateId],
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/documents", { params: { path: { candidateId } } })).items,
  });
  if (docs.isPending) return <span className="muted small">…</span>;
  if (docs.error) return <ErrorMessage error={docs.error} />;
  if (!docs.data.length) return <span className="muted small">No CV on record</span>;
  const profiles = profilesOf(docs.data);
  const going = profiles.find((p) => choiceKey(p.choice) === attached)?.choice.documentId;
  return <div><select aria-label={`Attach a CV of ${name}`} value={attached} onChange={(event) => {
    const choice = profiles.find((p) => choiceKey(p.choice) === event.target.value)?.choice;
    const doc = docs.data.find((d) => d.id === choice?.documentId);
    if (!doc || !choice) return;
    const { fileName, view } = attachedCv(doc, choice.asPdf === true);
    setAttached(event.target.value);
    onAttach(async () => {
      const blob = choice.asPdf ? await fetchDocumentPdf(doc.id) : await fetchDocumentFile(doc);
      return new File([blob], fileName, { type: blob.type });
    }, view ? { fileName, path: view } : null);
  }}>
    <option value="">📎 Attach CV…</option>
    {profiles.map(({ choice, label }) => <option key={choiceKey(choice)} value={choiceKey(choice)}>{choiceKey(choice) === attached ? `📎 ${label}` : label}</option>)}
  </select>{going && <CvContactWarnings cvs={[{ candidateId, documentId: going }]} />}</div>;
}

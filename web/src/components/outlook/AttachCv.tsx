// Candidate CV choices share the Word and PDF variants used by client email.
import { useQuery } from "@tanstack/react-query";
import { api, type Schemas, unwrap } from "../../api/client";
import { fetchDocumentFile, fetchDocumentPdf, pdfName } from "../../api/files";
import { choiceKey, profilesOf } from "../clientEmail/shortlistHtml";
import { ErrorMessage } from "../ErrorMessage";

/** Where an attached CV is seen in the app: HyPlug's own copy (its PDF), by the attachment's name. */
export interface AttachedCvView { fileName: string; path: string }
export type AttachCandidateCv = (loadFile: () => Promise<File>, view: AttachedCvView | null) => void;

/** The attachment's name, and where it is seen: a PDF as it is, a Word CV's PDF copy once made. */
export function attachedCv(doc: Schemas["Document"], asPdf: boolean): { fileName: string; view: string | null } {
  if (asPdf) return { fileName: pdfName(doc.fileName), view: `/v1/documents/${doc.id}/pdf` };
  if (doc.contentType === "application/pdf") return { fileName: doc.fileName, view: `/v1/documents/${doc.id}/file` };
  return { fileName: doc.fileName, view: doc.pdfStatus === "ready" ? `/v1/documents/${doc.id}/pdf` : null };
}

export function AttachCv({ candidateId, name, onAttach }: { candidateId: string; name: string; onAttach: AttachCandidateCv }) {
  const docs = useQuery({
    queryKey: ["documents", candidateId],
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/documents", { params: { path: { candidateId } } })).items,
  });
  if (docs.isPending) return <span className="muted small">…</span>;
  if (docs.error) return <ErrorMessage error={docs.error} />;
  if (!docs.data.length) return <span className="muted small">No CV on record</span>;
  const profiles = profilesOf(docs.data);
  return <select aria-label={`Attach a CV of ${name}`} value="" onChange={(event) => {
    const choice = profiles.find((p) => choiceKey(p.choice) === event.target.value)?.choice;
    const doc = docs.data.find((d) => d.id === choice?.documentId);
    if (!doc || !choice) return;
    const { fileName, view } = attachedCv(doc, choice.asPdf === true);
    onAttach(async () => {
      const blob = choice.asPdf ? await fetchDocumentPdf(doc.id) : await fetchDocumentFile(doc);
      return new File([blob], fileName, { type: blob.type });
    }, view ? { fileName, path: view } : null);
  }}>
    <option value="">📎 Attach CV…</option>
    {profiles.map(({ choice, label }) => <option key={choiceKey(choice)} value={choiceKey(choice)}>{label}</option>)}
  </select>;
}

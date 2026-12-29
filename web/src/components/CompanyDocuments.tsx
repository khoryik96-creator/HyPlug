// Documents kept with a client's terms of business or benefits (the signed
// terms, a benefits brochure), or neither (other: what an import brought, a
// company profile): drop or choose files, download them, and delete them for
// those given companies.documents:delete (Settings › Roles).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, throwFor, unwrap } from "../api/client";
import { downloadFrom, fetchFile, readCompanyBenefits, readCompanyTerms } from "../api/files";
import { getToken } from "../auth";
import { formatWhen } from "../labels";
import { DownloadIcon, IconButton, SparkIcon, TrashIcon, ViewIcon } from "./ActionIcons";
import { BenefitsDropReading } from "./BenefitsDropReading";
import { CV_TYPES, DropZone } from "./DropZone";
import { ErrorMessage } from "./ErrorMessage";
import { FileViewer } from "./FileViewer";
import { TermsDropReading } from "./TermsDropReading";
import { fileKind, fileSize } from "./fileKind";
import { browserShows } from "../fileShown";

type Doc = Schemas["CompanyDocument"];
type Section = Doc["section"];

export const companyDocumentsKey = (id: string) => ["company", id, "documents"] as const;

const WORDS: Record<Section, { label: string; drop: string }> = {
  terms: { label: "Terms documents", drop: "Drop the signed terms here" },
  benefits: { label: "Benefits documents", drop: "Drop a benefits document here" },
  other: { label: "Other files", drop: "Drop any other file here" },
};

/** The badge: one of a type HyPlug does not read (a spreadsheet an import brought) by its name's ending. */
const kindOf = (d: Doc) => (d.contentType === "application/octet-stream" ? /\.([a-z0-9]{1,4})$/i.exec(d.fileName)?.[1]?.toUpperCase() ?? "FILE" : fileKind(d.contentType));

export function CompanyDocuments({ companyId, companyName = "", section, permissions }: {
  companyId: string; companyName?: string; section: Section; permissions: Permission[];
}) {
  const queryClient = useQueryClient();
  const key = companyDocumentsKey(companyId);
  const docs = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}/documents", { params: { path: { companyId } } })).items,
  });
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) {
        const body = new FormData();
        body.append("section", section);
        body.append("file", file);
        const res = await fetch(`/v1/companies/${companyId}/documents`, {
          method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` },
        });
        if (!res.ok) await throwFor(res);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
    // It is also read into the form above for review: benefits (1.252.3), or terms (1.270.0). The first one dropped. Another file is only kept.
    onSuccess: (_, files) => {
      const file = files[0];
      if (file && section !== "other") void read(file.name, () => Promise.resolve(file));
    },
  });
  const [reading, setReading] = useState<{ fileName: string; id?: string; error?: string } | null>(null);
  const [busy, setBusy] = useState(false); // until Bola has read it: a second press would start over, and lose the first reading
  /** Bola reads a document into the form above: one just dropped, or one kept here (1.298.0). */
  const read = async (fileName: string, open: () => Promise<File>) => {
    setReading({ fileName }); setBusy(true);
    try {
      const r = await (section === "terms" ? readCompanyTerms : readCompanyBenefits)(companyId, { file: await open() });
      setReading({ fileName, id: r.id });
    } catch (e) {
      setReading({ fileName, error: e instanceof Error ? e.message : "Bola could not read this file." }); setBusy(false);
    }
  };
  const remove = useMutation({
    mutationFn: async (d: Doc) => {
      unwrap(await api.DELETE("/v1/companies/{companyId}/documents/{documentId}", { params: { path: { companyId, documentId: d.id } } }));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const download = useMutation({
    mutationFn: (d: Doc) => downloadFrom(path(d), d.fileName, d.contentType),
  });

  const [viewing, setViewing] = useState<Doc | null>(null);
  const viewable = (d: Doc) => browserShows(d.contentType);
  const path = (d: Doc) => `/v1/companies/${companyId}/documents/${d.id}/file`;
  const mine = (docs.data ?? []).filter((d) => d.section === section);
  const canAdd = permissions.includes("companies:update");
  const canDelete = permissions.includes("companies.documents:delete");
  const words = WORDS[section];
  const what = section === "terms" ? "terms" : "benefits";
  const starting = reading !== null && !reading.id && !reading.error;
  const DropReading = section === "terms" ? TermsDropReading : BenefitsDropReading;

  return (
    <div className="company-docs" role="group" aria-label={words.label}>
      {section !== "other" && <h4>Documents</h4>}
      <ErrorMessage error={docs.error ?? upload.error ?? remove.error ?? download.error} />
      {mine.length > 0 ? (
        <ul className="company-doc-list">
          {mine.map((d) => (
            <li key={d.id} className="doc-line">
              <span className={`doc-icon ${kindOf(d).toLowerCase()}`} aria-hidden="true">{kindOf(d)}</span>
              <div className="doc-main">
                <button type="button" className="doc-name" title={viewable(d) ? "View" : "Download"}
                  onClick={() => { if (viewable(d)) setViewing(d); else download.mutate(d); }}>{d.fileName}</button>
                <div className="doc-meta">{fileSize(d.sizeBytes)} · added {formatWhen(d.createdAt)}{d.createdByName ? ` by ${d.createdByName}` : ""}</div>
              </div>
              <div className="doc-buttons">
                {canAdd && section !== "other" && d.contentType !== "application/octet-stream" && (
                  <IconButton label={`Read ${d.fileName} with Bola`} tip="Bola reads it and fills in the form above for you to check" icon={<SparkIcon />}
                    className="icon-outline" disabled={busy} onClick={() => { void read(d.fileName, async () => new File([await fetchFile(path(d), d.contentType)], d.fileName, { type: d.contentType })); }} />
                )}
                {viewable(d) && <IconButton label={`View ${d.fileName}`} tip="View file" icon={<ViewIcon />} className="icon-outline"
                  onClick={() => { setViewing(d); }} />}
                <IconButton label={`Download ${d.fileName}`} tip="Download file" icon={<DownloadIcon />} className="icon-outline"
                  onClick={() => { download.mutate(d); }} />
                {/* Always there; only those given companies.documents:delete (admins, to start with) may use it. */}
                <IconButton label={`Delete ${d.fileName}`} tip={canDelete ? "Delete file" : "Only admins delete documents: ask one, or for the “Delete documents” permission"}
                  icon={<TrashIcon />} className="icon-outline" danger disabled={!canDelete || remove.isPending}
                  onClick={() => { if (window.confirm(`Delete ${d.fileName}? This cannot be undone.`)) remove.mutate(d); }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        !canAdd && <p className="muted small">No documents.</p>
      )}
      {viewing && (
        <FileViewer title={viewing.fileName} path={path(viewing)} type={viewing.contentType}
          onClose={() => { setViewing(null); }} actions={<button type="button" onClick={() => { download.mutate(viewing); }}>Download</button>} />
      )}
      {canAdd && (
        <DropZone accept={CV_TYPES} multiple disabled={upload.isPending} compact={mine.length > 0} // the big box only until there is one
          label={upload.isPending ? "Uploading…" : words.drop}
          hint="PDF, Word, text or a picture" onFiles={(files) => { upload.mutate(files); }} />
      )}
      {reading?.id && <DropReading key={reading.id} companyId={companyId} companyName={companyName} readingId={reading.id} fileName={reading.fileName} onBusy={setBusy} />}
      {starting && <p className="small muted" role="status">Bola is reading the {what} in {reading.fileName}…</p>}
      {reading?.error && <p className="warning">Bola could not read the {what} in {reading.fileName}: {reading.error} The file is kept.</p>}
    </div>
  );
}

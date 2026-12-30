// One CV shown in full: the PDF itself (or its text), with a version picker.
// Used where a CV is read side by side with something else.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { api, type Document, unwrap } from "../api/client";
import { downloadDocument, downloadDocumentPdf, fetchDocumentFile, fetchDocumentPdf, pdfName } from "../api/files";
import { DownloadIcon, FileIcon, IconButton, PdfDownloadIcon, TextIcon } from "./ActionIcons";
import { browserShows, notShown } from "../fileShown";
import { Marked } from "./cvMarking";
import { ZoomTools } from "./cvPages/CvTools";
import { SearchedCv } from "./cvPages/SearchedCv";
import { ErrorMessage } from "./ErrorMessage";
import { isReferenceFile } from "./referenceFiles";
import { bringUp } from "./useUnderBars";

export const SOURCE: Record<Document["source"], string> = {
  original: "Original", jobstreet: "JobStreet", linkedin: "LinkedIn", formatted: "Formatted", other: "Other", reference: "Reference",
};
export const label = (d: Document) => `${SOURCE[d.source]}: ${d.fileName}`;

export function useDocument(id: string | undefined) {
  return useQuery({
    queryKey: ["document", id],
    enabled: Boolean(id),
    queryFn: async () => unwrap(await api.GET("/v1/documents/{documentId}", { params: { path: { documentId: id ?? "" } } })),
  });
}

/**
 * The CV a recruiter most likely wants: the main CV (1.228.0; the first of theirs is it by itself, 1.303.0),
 * else the newest one the candidate sent (not one the app formatted, nor a referee's file: only when there
 * is nothing else, on CV and files).
 */
export function latestCv(docs: Document[]): Document | undefined {
  const cvs = docs.filter((d) => !isReferenceFile(d));
  const main = cvs.find((d) => d.main);
  if (main) return main;
  const theirs = cvs.filter((d) => d.source !== "formatted");
  return [...(theirs.length > 0 ? theirs : cvs.length > 0 ? cvs : docs)].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

/** A candidate's CVs and the one shown: the main CV, else the newest they sent, until another is picked. */
export function useCandidateCv(candidateId: string, enabled = true) {
  const docs = useQuery({
    queryKey: ["documents", candidateId],
    enabled,
    queryFn: async () =>
      unwrap(await api.GET("/v1/candidates/{candidateId}/documents", { params: { path: { candidateId } } })).items,
  });
  const [picked, setPicked] = useState<string | undefined>();
  const list = docs.data ?? [];
  const selected = picked ?? latestCv(list)?.id;
  const doc = useDocument(selected);
  return { docs, list, selected, setPicked, doc };
}

export function CvPane({ docs, doc, selected, onSelect, title, highlight = "", onStopMarking, unified = false, actions, toolbar }: {
  unified?: boolean;
  actions?: ReactNode;
  toolbar?: { target: HTMLElement | null; details: ReactNode };
  docs: Document[];
  doc: Document | undefined;
  selected: string | undefined;
  onSelect: (id: string) => void;
  /** A heading for the pane (on the candidate's page). */
  title?: string;
  /** A boolean search whose words to mark on the CV, as it looks, until Stop marking. */
  highlight?: string;
  onStopMarking?: () => void;
}) {
  // Opened from a search, its pages are drawn by HyPlug itself: on the browser's own viewer nothing can be marked.
  const [searched] = useState(highlight.trim());
  const [marking, setMarking] = useState(searched);
  const [view, setView] = useState<"original" | "text">("original");
  const [zoom, setZoom] = useState<number | null>(null);
  const [drawn, setDrawn] = useState<{ id: string; zoom: number | null }>(); // the file drawn so, and how large
  const pane = useRef<HTMLElement>(null);
  // A PDF or a picture shows itself; a Word, RTF or ODT file shows its PDF copy once made. A picture browsers cannot draw: its text while words are marked.
  const looks = doc !== undefined && (doc.contentType === "application/pdf" || (isImage(doc) && !(marking && undrawn(doc.contentType))) || doc.pdfStatus === "ready");
  const asText = !looks || view === "text";
  // From its text too: without the marks the CV is shown as it looks.
  const stopMarking = () => { setMarking(""); setView("original"); onStopMarking?.(); };
  const viewButton = looks && <IconButton label={asText ? "Show original" : "Show text"} icon={asText ? <FileIcon /> : <TextIcon />} onClick={() => { setView(asText ? "original" : "text"); }} />;
  // The file itself, under its own name: a formatted CV is a Word file, and
  // the preview is only a PDF copy of it.
  const downloadButton = doc && (
    <IconButton label={isWord(doc) ? `Download the Word file, ${doc.fileName}` : `Download ${doc.fileName}`}
      tip={isWord(doc) ? "Download the Word file" : "Download"} icon={<DownloadIcon />} onClick={() => { void downloadDocument(doc); }} />
  );
  // A Word CV's PDF copy too (a formatted CV to send as PDF), named after it.
  const pdfButton = doc && isWord(doc) && doc.pdfStatus === "ready" && (
    <IconButton label={`Download as PDF, ${pdfName(doc.fileName)}`} tip="Download as PDF" icon={<PdfDownloadIcon />}
      onClick={() => { void downloadDocumentPdf(doc); }} />
  );
  return (
    <section ref={pane} className="panel" aria-label={doc ? label(doc) : "CV"}>
      {toolbar?.target && createPortal(<>{viewButton}{downloadButton}{pdfButton}{toolbar.details}</>, toolbar.target)}
      <div className="row">
        {title && <h3 className="cv-pane-title">{title}</h3>}
        {unified && doc && <strong className="cv-selected-name">{doc.fileName}</strong>}
        {!unified && <select aria-label="CV version" value={selected ?? ""} onChange={(e) => { onSelect(e.target.value); }}>
          {docs.map((d) => <option key={d.id} value={d.id}>{label(d)}</option>)}
        </select>}
        {!toolbar && viewButton}
        {!toolbar && downloadButton}
        {!toolbar && pdfButton}
        {drawn?.zoom && drawn.id === doc?.id && !asText && <ZoomTools zoom={drawn.zoom} onZoom={setZoom} />}
        {actions}
      </div>
      {!doc ? <p className="muted">Loading…</p> : !asText ? (searched
        ? <SearchedCv key={doc.id} doc={doc} boolean={marking} onGo={() => { bringUp(pane.current); }} onStop={stopMarking} onText={() => { setView("text"); }}
          zoom={zoom} onShown={(at) => { setDrawn({ id: doc.id, zoom: at }); }} otherwise={<Original doc={doc} />} />
        : <Original key={doc.id} doc={doc} />) : (
        <>
          {doc.pdfStatus === "queued" && <p className="muted small" role="status">Making a preview of the Word file… its text meanwhile:</p>}
          {doc.pdfStatus === "failed" && isWord(doc) && <p className="muted small">No preview of this Word file could be made, so this is its text. Download the Word file to see it as it looks.</p>}
          {marking ? <Marked key={doc.id} doc={doc} boolean={marking} onClear={stopMarking} />
            : <pre className="extracted">{doc.extractedText ?? doc.errorMessage ?? "No text has been read from this file yet."}</pre>}
        </>
      )}
    </section>
  );
}

/** The file itself, as the browser shows it: a PDF (or a Word file's PDF copy), or a picture. */
export function Original({ doc }: { doc: Document }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const { id, contentType } = doc;
  useEffect(() => {
    let current: string | null = null;
    let cancelled = false;
    if (undrawn(contentType)) return undefined; // nothing the page can show: not fetched
    (contentType === "application/pdf" || contentType.startsWith("image/") ? fetchDocumentFile({ id, contentType }) : fetchDocumentPdf(id)).then(
      (blob) => {
        if (cancelled) return;
        current = URL.createObjectURL(blob);
        setUrl(current);
      },
      (e: unknown) => { if (!cancelled) setError(e); },
    );
    return () => {
      cancelled = true;
      if (current) URL.revokeObjectURL(current);
    };
  }, [id, contentType]); // not on every refresh of the document's details
  if (undrawn(contentType)) return <p className="muted">{notShown(contentType)}</p>;
  if (error) return <ErrorMessage error={error} />;
  if (!url) return <p className="muted">Loading…</p>;
  return isImage(doc)
    ? <div className="cv-picture"><img src={url} alt={doc.fileName} /></div>
    // A Word file's PDF copy hides the viewer's own toolbar: its download
    // would save the copy as a PDF under a made-up name, not the Word file.
    : <iframe className="cv-frame" title={doc.fileName} src={contentType === "application/pdf" ? url : `${url}#toolbar=0&navpanes=0`} />;
}

/** A Word file (.docx or .doc), such as every formatted CV. */
export const isWord = (doc: Document) => /wordprocessingml|msword/.test(doc.contentType);

/** A picture of a CV (read with OCR): shown as it is. */
export const isImage = (doc: Document | undefined) => Boolean(doc?.contentType.startsWith("image/"));
/** A picture browsers cannot draw (HEIC, TIFF): offered to download instead. */
const undrawn = (contentType: string) => contentType.startsWith("image/") && !browserShows(contentType);

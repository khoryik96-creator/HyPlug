// One CV shown in full: the PDF itself (or its text), with a version picker.
// Used where a CV is read side by side with something else.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { api, type Document, unwrap } from "../api/client";
import { downloadDocument, downloadDocumentPdf, fetchDocumentFile, fetchDocumentPdf, pdfName } from "../api/files";
import { DownloadIcon, FileIcon, IconButton, PdfDownloadIcon, TextIcon } from "./ActionIcons";
import { browserShows, notShown } from "../fileShown";
import { ErrorMessage } from "./ErrorMessage";
import { isReferenceFile } from "./referenceFiles";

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
 * The CV a recruiter most likely wants: the one tagged the main CV (1.228.0), else the newest one the
 * candidate sent (not one the app formatted, nor a referee's file: only when there is nothing else, on CV
 * and files).
 */
export function latestCv(docs: Document[]): Document | undefined {
  const cvs = docs.filter((d) => !isReferenceFile(d));
  const main = cvs.find((d) => d.main);
  if (main) return main;
  const theirs = cvs.filter((d) => d.source !== "formatted");
  return [...(theirs.length > 0 ? theirs : cvs.length > 0 ? cvs : docs)].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

/** A candidate's CVs and the one shown: the newest they sent, until another is picked. */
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
  /** A boolean search whose words to mark in the text (shown as text then, until Stop marking: the file itself again). */
  highlight?: string;
  onStopMarking?: () => void;
}) {
  const [marking, setMarking] = useState(highlight.trim());
  const [view, setView] = useState<"original" | "text">(marking ? "text" : "original");
  // A PDF or a picture shows itself; a Word, RTF or ODT file shows its PDF copy once made.
  const isPdf = doc?.contentType === "application/pdf" || isImage(doc) || doc?.pdfStatus === "ready";
  const showOtherView = () => { setView(view === "original" ? "text" : "original"); };
  // The text was shown only for its marks: without them the CV is shown as it looks.
  const stopMarking = () => { setMarking(""); setView("original"); onStopMarking?.(); };
  const viewLabel = view === "original" ? "Show text" : "Show original";
  const viewButton = isPdf && <IconButton label={viewLabel} icon={view === "original" ? <TextIcon /> : <FileIcon />} onClick={showOtherView} />;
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
    <section className="panel" aria-label={doc ? label(doc) : "CV"}>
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
        {actions}
      </div>
      {doc && marking && view === "text" && <Marked key={doc.id} doc={doc} boolean={marking} onClear={stopMarking} />}
      {!doc ? <p className="muted">Loading…</p> : isPdf && view === "original" ? <Original key={doc.id} doc={doc} /> : marking ? null : (
        <>
          {doc.pdfStatus === "queued" && <p className="muted small" role="status">Making a preview of the Word file… its text meanwhile:</p>}
          {doc.pdfStatus === "failed" && isWord(doc) && <p className="muted small">No preview of this Word file could be made, so this is its text. Download the Word file to see it as it looks.</p>}
          <pre className="extracted">{doc.extractedText ?? doc.errorMessage ?? "No text has been read from this file yet."}</pre>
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

/** What was found of a search's words in a CV: each word to go to its next place, the next place of any, and no more marking. */
export function MarkingBar({ says, words, order, at, onGo, onStop, children }: {
  /** How many places there are, and of what. */
  says: ReactNode;
  words: readonly { key: string; shown: string; count: number }[];
  /** The word at each place, in reading order. */
  order: readonly string[];
  /** The place last gone to (-1: none yet). */
  at: number;
  onGo: (place: number) => void;
  onStop: () => void;
  children?: ReactNode;
}) {
  // A word's next place after the one shown (round to its first).
  const jump = (word: string) => {
    const places = order.flatMap((w, i) => (w === word ? [i] : []));
    onGo(places.find((i) => i > at) ?? places[0] ?? -1);
  };
  return (
    <div className="marking" role="status">
      <span>{says}</span>
      {words.map((w) => (
        <button key={w.key} type="button" className="kw" title={`Go to the next "${w.shown}"`} onClick={() => { jump(w.key); }}>
          {w.shown} <i>{String(w.count)}</i>
        </button>
      ))}
      {children}
      {order.length > 0 && (
        <button type="button" className="link" onClick={() => { onGo((at + 1) % order.length); }}>
          {at < 0 ? "Go to the first" : `Next place (${String(at + 1)} of ${String(order.length)})`}
        </button>
      )}
      <button type="button" className="link" onClick={onStop}>Stop marking</button>
    </div>
  );
}

/** Where a CV has the words of a boolean search: its text in parts, those found marked. */
export function useHighlights(documentId: string | undefined, boolean: string) {
  return useQuery({
    queryKey: ["document-highlights", documentId, boolean],
    enabled: Boolean(documentId) && boolean !== "",
    queryFn: async () => unwrap(await api.GET("/v1/documents/{documentId}/highlights", { params: { path: { documentId: documentId ?? "" }, query: { boolean } } })),
  });
}

/** The CV's text with the search's words marked: how many places, each word to jump to. */
export function Marked({ doc, boolean, onClear }: { doc: Document; boolean: string; onClear: () => void }) {
  const hl = useHighlights(doc.id, boolean);
  const marks = useRef<HTMLElement[]>([]);
  const [at, setAt] = useState(-1); // the place last jumped to
  const parts = hl.data?.parts ?? [];
  const found = markedWords(parts);
  const go = (i: number) => {
    const el = marks.current[i];
    if (!el) return;
    setAt(i);
    if (typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  return (
    <>
      <MarkingBar words={found.words} order={found.order} at={at} onGo={go} onStop={onClear} says={<>
        {hl.data ? (hl.data.matches === 0 ? "None of the words of" : `${String(hl.data.matches)} place${hl.data.matches === 1 ? "" : "s"} for`) : "Marking"}
        {" "}<code>{boolean}</code>
      </>} />
      <ErrorMessage error={hl.error} />
      <pre className="extracted">
        {hl.data ? parts.map((p, i) => {
          if (!p.match) return <span key={i}>{p.text}</span>;
          const n = found.placeOf[i] ?? -1;
          return <mark key={i} className={n === at ? "cur" : undefined} ref={(el) => { if (el) marks.current[n] = el; }}>{p.text}</mark>;
        }) : doc.extractedText}
      </pre>
    </>
  );
}

/**
 * The marked words of a text: each word once (as first written, with how many
 * places), the word at each place in order, and each marked part's place.
 */
export function markedWords(parts: { text: string; match: boolean }[]) {
  const words = new Map<string, { key: string; shown: string; count: number }>();
  const order: string[] = [];
  const placeOf: Record<number, number> = {};
  parts.forEach((p, i) => {
    if (!p.match) return;
    const key = p.text.trim().toLowerCase();
    const word = words.get(key) ?? { key, shown: p.text.trim(), count: 0 };
    words.set(key, { ...word, count: word.count + 1 });
    placeOf[i] = order.length;
    order.push(key);
  });
  return { words: [...words.values()], order, placeOf };
}

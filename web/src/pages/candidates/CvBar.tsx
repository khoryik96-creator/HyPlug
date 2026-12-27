// The bar over a CV: their own or the formatted one, which file, how large it
// is shown, and what can be done with it.
import type { ReactNode } from "react";

import type { Document } from "../../api/client";
import { downloadDocument, downloadDocumentPdf } from "../../api/files";
import { DownloadIcon, FileIcon, PdfDownloadIcon, SparkIcon, TextIcon } from "../../components/ActionIcons";
import { isWord, label } from "../../components/CvPane";
import { TwoViews } from "../../components/list/TwoViews";
import type { CvFiles, CvSide } from "./useCvFiles";
import { useFileAddress } from "./useFileAddress";

const STEPS = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5];
/** The next step up or down from a zoom, which may be between two (as wide as there is room); none past the last. */
export const nextZoom = (from: number, up: boolean): number | undefined =>
  up ? STEPS.find((z) => z > from + 0.005) : STEPS.findLast((z) => z < from - 0.005);

export function CvBar({ files, file, pages, zoom, onZoom, text, onText, details, onDetails }: {
  files: CvFiles;
  /** The CV as it looks, once here. */
  file: Blob | undefined;
  /** How many pages it has, once drawn. */
  pages: number | undefined;
  /** The zoom it is shown at; null where there is none to change (a picture, its text). */
  zoom: number | null;
  /** null: as wide as there is room. */
  onZoom: (zoom: number | null) => void;
  /** Its text is shown instead of the CV as it looks; onText is left out where there is only text. */
  text: boolean;
  onText?: () => void;
  details: boolean;
  onDetails: () => void;
}) {
  const { doc } = files;
  const ownWindow = useFileAddress(file, "href");
  const step = (up: boolean) => {
    const next = zoom === null ? undefined : nextZoom(zoom, up);
    return { disabled: next === undefined, onClick: () => { if (next !== undefined) onZoom(next); } };
  };
  return (
    <div className="cvs-bar" role="group" aria-label="The CV">
      <TwoViews<CvSide> small label="Which CV" value={files.side} onChange={files.choose} options={[
        { id: "theirs", label: "Their CV", icon: <FileIcon />, title: "The CV they sent" },
        { id: "formatted", label: "Formatted", icon: <SparkIcon />, title: files.sides.formatted.length > 0 ? "The CV formatted with HyPlug" : "No formatted CV yet: make one here" },
      ]} />
      {doc && (files.files.length > 1
        ? <select className="cvs-file" aria-label="Which file" value={doc.id} onChange={(e) => { files.pick(e.target.value); }}>
          {files.files.map((d) => <option key={d.id} value={d.id}>{fileLabel(d)}</option>)}
        </select>
        : <span className="cvs-file" title={fileLabel(doc)}>{fileLabel(doc)}</span>)}
      {pages !== undefined && <span className="cvs-pages">{pages === 1 ? "1 page" : `${String(pages)} pages`}</span>}
      <span className="cvs-tools">
        {zoom !== null && <>
          <Tool label="Smaller" icon={<Line d="M3.5 8h9" />} {...step(false)} />
          <button type="button" className="cvs-zoom" title="As wide as there is room" aria-label={`Shown at ${percent(zoom)}. Press for as wide as there is room`} onClick={() => { onZoom(null); }}>{percent(zoom)}</button>
          <Tool label="Bigger" icon={<Line d="M3.5 8h9M8 3.5v9" />} {...step(true)} />
          <span className="cvs-line" aria-hidden="true" />
        </>}
        {doc && onText && <Tool label={text ? "Show the CV as it looks" : "Show its text"} icon={text ? <FileIcon /> : <TextIcon />} onClick={onText} />}
        {doc && <Tool label={isWord(doc) ? "Download the Word file" : "Download the CV"} icon={<DownloadIcon />} onClick={() => { void downloadDocument(doc); }} />}
        {doc && isWord(doc) && doc.pdfStatus === "ready" && <Tool label="Download as PDF" icon={<PdfDownloadIcon />} onClick={() => { void downloadDocumentPdf(doc); }} />}
        {file && <a ref={ownWindow} className="cvs-tool" target="_blank" rel="noopener" aria-label="Open the CV in a window of its own" title="Open the CV in a window of its own"><Line d="M9.5 2.5h4v4M13.2 2.8 8 8M11.5 9.5v3.2c0 .5-.4.8-.8.8H3.3c-.4 0-.8-.3-.8-.8V5.3c0-.4.4-.8.8-.8h3.2" /></a>}
        <button type="button" className="cvs-details-on" aria-pressed={details} title={details ? "Give the CV all the room" : "Their details, notes, activity and jobs beside the CV"} onClick={onDetails}>Details</button>
      </span>
    </div>
  );
}

const percent = (zoom: number) => `${String(Math.round(zoom * 100))}%`;

/** The file's name; where it came from first, when not from themselves or HyPlug ("JobStreet: …"). */
const fileLabel = (d: Document) => (d.source === "original" || d.source === "formatted" ? d.fileName : label(d));

function Tool({ label: says, icon, onClick, disabled }: { label: string; icon: ReactNode; onClick: () => void; disabled?: boolean }) {
  return <button type="button" className="cvs-tool" aria-label={says} title={says} disabled={disabled} onClick={onClick}>{icon}</button>;
}

const Line = ({ d }: { d: string }) => <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

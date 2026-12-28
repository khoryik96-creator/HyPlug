// The bar over a CV: their own or the formatted one, which file, how large it
// is shown, and what can be done with it.
import type { Document } from "../../api/client";
import { downloadDocument, downloadDocumentPdf } from "../../api/files";
import { DownloadIcon, FileIcon, PdfDownloadIcon, SparkIcon, TextIcon } from "../../components/ActionIcons";
import { isWord, label } from "../../components/CvPane";
import { CvTool, Line, ZoomTools } from "../../components/cvPages/CvTools";
import { TwoViews } from "../../components/list/TwoViews";
import type { CvFiles, CvSide } from "./useCvFiles";
import { useFileAddress } from "./useFileAddress";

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
        {zoom !== null && <><ZoomTools zoom={zoom} onZoom={onZoom} /><span className="cvs-line" aria-hidden="true" /></>}
        {doc && onText && <CvTool label={text ? "Show the CV as it looks" : "Show its text"} icon={text ? <FileIcon /> : <TextIcon />} onClick={onText} />}
        {doc && <CvTool label={isWord(doc) ? "Download the Word file" : "Download the CV"} icon={<DownloadIcon />} onClick={() => { void downloadDocument(doc); }} />}
        {doc && isWord(doc) && doc.pdfStatus === "ready" && <CvTool label="Download as PDF" icon={<PdfDownloadIcon />} onClick={() => { void downloadDocumentPdf(doc); }} />}
        {file && <a ref={ownWindow} className="cvs-tool" target="_blank" rel="noopener" aria-label="Open the CV in a window of its own" title="Open the CV in a window of its own"><Line d="M9.5 2.5h4v4M13.2 2.8 8 8M11.5 9.5v3.2c0 .5-.4.8-.8.8H3.3c-.4 0-.8-.3-.8-.8V5.3c0-.4.4-.8.8-.8h3.2" /></a>}
        <button type="button" className="cvs-details-on" aria-pressed={details} title={details ? "Give the CV all the room" : "Their details, notes, activity and jobs beside the CV"} onClick={onDetails}>Details</button>
      </span>
    </div>
  );
}

/** The file's name; where it came from first, when not from themselves or HyPlug ("JobStreet: …"). */
const fileLabel = (d: Document) => (d.source === "original" || d.source === "formatted" ? d.fileName : label(d));

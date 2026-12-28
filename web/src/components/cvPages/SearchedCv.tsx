// A CV opened from a search, on the candidate's page: its own pages, as the
// file looks, with the words searched for marked on them and a bar to go from
// one to the next. After Stop marking, the same pages without the marks. On a
// scan or a photo words cannot be marked: said, with its text to look in.
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import type { Document } from "../../api/client";
import { previewOf } from "../../api/files";
import { checkForNewVersion, isLoadFailure } from "../../newVersion";
import { cvFileQuery } from "../cvList";
import { MarkingBar } from "../cvMarking";
import { ErrorMessage } from "../ErrorMessage";
import { CvPages } from "./CvPages";
import { widestZoom } from "./CvTools";
import { useMarkedPlaces } from "./useMarkedPlaces";

/** Give it a new key for a new file. */
export function SearchedCv({ doc, boolean, onGo, onStop, onText, zoom, onShown, otherwise }: {
  doc: Document;
  /** The search whose words are marked ("" for none any more). */
  boolean: string;
  /** A place is gone to: the CV is to stand where it can be read. */
  onGo: () => void;
  onStop: () => void;
  /** Shows its text instead, with the words marked in it. */
  onText: () => void;
  /** null: as wide as there is room. */
  zoom: number | null;
  /** The zoom its pages are shown at, once drawn (null: not drawn here after all). */
  onShown: (zoom: number | null) => void;
  /** The file as the browser shows it: a picture, or a PDF that cannot be drawn here (a password on it). */
  otherwise: ReactNode;
}) {
  const [most] = useState(widestZoom);
  const [failed, setFailed] = useState(false);
  const isPages = previewOf(doc.id, doc.contentType, doc.pdfStatus)?.type === "application/pdf";
  const file = useQuery({ ...cvFileQuery(doc), enabled: isPages });
  const { inText, marks, pages, bar } = useMarkedPlaces(doc.id, doc.id, boolean);
  const inIt = (inText.data?.matches ?? 0) > 0;
  const picture = !isPages || marks?.written === false;
  const search = <code>{boolean}</code>;
  const says = inText.data && !inIt ? <>None of the words of {search} are in this file</>
    : inIt && failed ? "Words cannot be marked on this file."
    : inIt && picture ? "This CV is a picture: words cannot be marked on it."
    : !marks ? <>Marking {search}</>
    : marks.places.length === 0 ? <>The words of {search} were not found on these pages.</>
    : <>{marks.places.length === 1 ? "1 place" : `${String(marks.places.length)} places`} for {search}</>;
  return (
    <>
      {boolean && (
        <MarkingBar {...bar} onGo={(place) => { bar.onGo(place); onGo(); }} says={says} onStop={onStop}>
          {inIt && (picture || failed || marks?.places.length === 0) && <button type="button" className="link" onClick={onText}>Show its text, marked</button>}
        </MarkingBar>
      )}
      <ErrorMessage error={inText.error ?? (file.data ? null : file.error)} />
      {!isPages || failed ? otherwise
        : file.data ? <CvPages file={file.data} title={doc.fileName} zoom={zoom} most={most} {...pages} onZoom={onShown} onFail={(e) => {
          if (isLoadFailure(e)) void checkForNewVersion();
          onShown(null);
          setFailed(true);
        }} />
        : !file.error && <div className="cv-pages" role="status" aria-busy="true"><span className="visually-hidden">Opening the CV…</span></div>}
    </>
  );
}

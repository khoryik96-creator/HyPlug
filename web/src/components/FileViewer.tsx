// A file shown in the app (an invoice, a client's document) instead of
// downloaded: a dialog over the page with the PDF or picture, and buttons.
import { useEffect, useRef, useState, type ReactNode } from "react";

import { fetchFile, fetchMadeFile } from "../api/files";
import { ErrorMessage } from "./ErrorMessage";
import { PdfFrame } from "./PdfFrame";

export function FileViewer({ title, path, type, made = false, actions, onClose }: {
  /** made: the server makes the file when asked (a Word attachment's PDF), so it is waited for. */
  title: string; path: string; type: string; made?: boolean; actions?: ReactNode; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { url, error } = useFileUrl(path, type, made);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
    }
  }, []);
  return (
    <dialog ref={dialog} className="file-viewer" aria-label={title} onClose={onClose} onCancel={onClose}>
      <header className="file-viewer-head">
        <strong>{title}</strong>
        <span className="row">
          {actions}
          <button type="button" onClick={onClose}>Close</button>
        </span>
      </header>
      <ErrorMessage error={error} />
      {!url && !error && <p className="muted file-viewer-wait">Making the preview…</p>}
      {url && <FileBody title={title} url={url} type={type} />}
    </dialog>
  );
}

/** A file's picture or PDF, filling the space it is given. */
export function FileBody({ title, url, type }: { title: string; url: string; type: string }) {
  return type.startsWith("image/")
    ? <img className="file-viewer-body" src={url} alt={title} />
    : <PdfFrame className="file-viewer-body" title={title} url={url} />;
}

/** A file of the app's as a page-local address (for a preview), released when no longer shown.
 * made: the server makes it when asked (fetchMadeFile); waiting stops when it is no longer shown. */
export function useFileUrl(path: string, type: string, made = false): { url: string | null; error: unknown } {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let shown: string | null = null;
    let live = true;
    const stop = new AbortController();
    (made ? fetchMadeFile(path, type, stop.signal) : fetchFile(path, type, stop.signal))
      .then((blob) => { if (live) { shown = URL.createObjectURL(blob); setUrl(shown); } })
      .catch((e: unknown) => { if (live) setError(e); });
    return () => { live = false; stop.abort(); if (shown) URL.revokeObjectURL(shown); };
  }, [path, type, made]);
  return { url, error };
}

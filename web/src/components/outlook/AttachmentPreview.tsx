// An attachment seen beside the email, as Outlook shows it: the file large on
// the left, the message still readable on the right. Close (or Escape) gives
// the message its whole width back. Where there is no room beside it (a docked
// window, a phone), the file opens in the viewer over the page instead.
import { createContext, type KeyboardEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react";

import { CloseIcon, DownloadIcon, IconButton } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import { FileBody, useFileUrl } from "../FileViewer";

/** A file to preview: its name, where the app reads it, its type, and how it is downloaded.
 * made: the server makes it when asked (a Word file's PDF), so it is waited for. */
export interface PreviewedFile {
  title: string;
  path: string;
  type: string;
  made?: boolean;
  download: () => void;
}

const Beside = createContext<((file: PreviewedFile) => void) | null>(null);

/** Shows a file beside the message, or null where there is no room (the viewer opens over the page). */
export function usePreviewBeside(): ((file: PreviewedFile) => void) | null {
  return useContext(Beside);
}

/** Its children with an attachment previewed on their left when one is opened.
 * onShowing says whether one is (so the page can make room). */
export function WithPreviewBeside({ enabled, onShowing, children }: {
  enabled: boolean; onShowing?: (showing: boolean) => void; children: ReactNode;
}) {
  const [file, setFile] = useState<PreviewedFile | null>(null);
  const showing = enabled && file !== null;
  useEffect(() => { // onShowing: a state setter, the same every time
    onShowing?.(showing);
    return () => { if (showing) onShowing?.(false); };
  }, [showing, onShowing]);
  // Escape closes the preview, not the window it is in.
  const escape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && showing) { event.preventDefault(); event.stopPropagation(); setFile(null); }
  };
  // The same elements whether or not there is room beside (docking the window
  // switches it): the message is never drawn afresh, so nothing typed is lost.
  return (
    <Beside.Provider value={enabled ? setFile : null}>
      <div className={showing ? "preview-beside showing" : "preview-beside"} onKeyDownCapture={escape}>
        {showing && <AttachmentPreview key={file.path} file={file} onClose={() => { setFile(null); }} />}
        <div className="preview-beside-main">{children}</div>
      </div>
    </Beside.Provider>
  );
}

function AttachmentPreview({ file, onClose }: { file: PreviewedFile; onClose: () => void }) {
  const { url, blob, error } = useFileUrl(file.path, file.type, file.made === true);
  const shown = useRef<HTMLElement>(null);
  useEffect(() => { shown.current?.focus(); }, []); // Escape closes it from here
  return (
    <section ref={shown} tabIndex={-1} className="attachment-preview" aria-label={`Preview of ${file.title}`}>
      <header className="attachment-preview-head">
        <strong title={file.title}>{file.title}</strong>
        <span className="row">
          <IconButton label={`Download ${file.title}`} tip="Download" icon={<DownloadIcon />} onClick={file.download} />
          <IconButton label="Close the preview" tip="Close" icon={<CloseIcon />} onClick={onClose} />
        </span>
      </header>
      <ErrorMessage error={error} />
      {!url && !error && <p className="muted file-viewer-wait">Making the preview…</p>}
      {url && blob && <FileBody title={file.title} url={url} blob={blob} type={file.type} />}
    </section>
  );
}

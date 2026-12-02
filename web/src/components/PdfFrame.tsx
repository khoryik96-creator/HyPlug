// A PDF inside the page (a job's JD, an invoice, an attachment, a CV for a
// client), in the browser's own viewer. It shows a page's whole width but
// never more than its actual size: told to fit the width, the viewer blew a
// page up to 168% in a wide pane (1.105.1). The zoom is worked out from the
// frame's width once, when it opens.
import { useLayoutEffect, useRef, useState } from "react";

/** An A4 or Letter page's width in the viewer at 100%, with its scroll bar (px). */
const PAGE_PX = 832;

/** The zoom (%) that shows a page's whole width in a frame this wide: at most 100, at least 25. */
export function pdfZoom(frameWidth: number): number {
  return Math.max(25, Math.min(100, Math.floor((frameWidth / PAGE_PX) * 100)));
}

export function PdfFrame({ url, title, className }: { url: string; title: string; className: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [zoom, setZoom] = useState<number | null>(null); // known once the frame is laid out
  useLayoutEffect(() => { setZoom(pdfZoom(frame.current?.clientWidth ?? 0)); }, []);
  return <iframe ref={frame} className={className} title={title} src={zoom === null ? undefined : `${url}#navpanes=0&zoom=${String(zoom)}`} />;
}

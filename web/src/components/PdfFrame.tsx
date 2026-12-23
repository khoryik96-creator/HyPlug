// A PDF inside the page (a job's JD, an invoice, an attachment, a CV for a
// client), in the browser's own viewer. It shows a page's whole width but
// never more than its actual size: told to fit the width, the viewer blew a
// page up to 168% in a wide pane (1.105.1). The page's width is read from the
// PDF itself (a landscape page, an A3 sheet or a slide is wider than A4, and
// would be cut off at a zoom worked out for A4: 1.105.2), from the file the
// caller already holds: the page's security rules do not let it fetch the
// page-local address again. A PDF whose size cannot be read is taken for a
// Letter page. The zoom is worked out from the frame's width when it opens,
// and again once a new width has settled (a job ad shown Side by side, a
// window resized, a pane shown that was hidden): the PDF then opens afresh at
// the new zoom.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** A Letter page's width (pt), taken when a PDF's own cannot be read (A4 is a little narrower). */
const LETTER_PT = 612;
/** How long a new width must hold before the PDF opens again at its zoom (ms): not with every step of a drag. */
export const RESIZE_SETTLE_MS = 300;
/** How much of a PDF is read for its page size (the page boxes are near its start or in its page tree). */
const READ_BYTES = 4_000_000;
/** At most this many packed object groups are unpacked looking for page boxes. */
const MAX_PACKED = 40;

/** The zoom (%) that shows a page this wide (pt) whole in a frame this wide (px): at most 100, at least 25. */
export function pdfZoom(frameWidth: number, pageWidthPt = LETTER_PT): number {
  const pagePx = pageWidthPt * (96 / 72) + 16; // at 100%, with the viewer's scroll bar
  return Math.max(25, Math.min(100, Math.floor((frameWidth / pagePx) * 100)));
}

/** The widest page box (pt) in a PDF's text, turned pages counted on their side; null when none can be read. */
export function widestPage(pdf: string): number | null {
  let widest: number | null = null;
  const turned = /\/Rotate\s+(90|270)\b/.test(pdf);
  for (const m of pdf.matchAll(/\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/g)) {
    const w = Math.abs(Number(m[3]) - Number(m[1]));
    const h = Math.abs(Number(m[4]) - Number(m[2]));
    const across = turned ? Math.max(w, h) : w;
    if (Number.isFinite(across) && across > 0 && (widest === null || across > widest)) widest = across;
  }
  return widest;
}

/** Inflates zlib-packed bytes with the browser's own decompressor. */
async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const unpack = new DecompressionStream("deflate");
  const writer = unpack.writable.getWriter();
  void writer.write(bytes).catch(() => undefined);
  void writer.close().catch(() => undefined);
  return new TextDecoder("latin1").decode(await new Response(unpack.readable).arrayBuffer());
}

/** A PDF's text with its packed object groups unpacked: most PDFs made since 2005 may keep their page boxes there. */
export async function pdfText(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const text = new TextDecoder("latin1").decode(bytes); // one character per byte: positions match
  if (typeof DecompressionStream === "undefined") return text;
  const parts = [text];
  let n = 0;
  for (const m of text.matchAll(/<<((?:(?!>>\s*stream)[\s\S]){0,800})>>\s*stream\r?\n/g)) {
    const head = m[1] ?? "";
    if (!/\/Type\s*\/ObjStm/.test(head) || !/\/FlateDecode/.test(head)) continue;
    const length = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(head);
    const from = m.index + m[0].length;
    const to = length ? from + Number(length[1]) : text.indexOf("endstream", from);
    if (to <= from) continue;
    try { parts.push(await inflate(bytes.subarray(from, to))); } catch { /* damaged: the rest is still read */ }
    if (++n >= MAX_PACKED) break;
  }
  return parts.join("\n");
}

/** The widest page (pt) of this PDF; null when it cannot be read (undefined while it is read). */
function usePageWidth(file: Blob): number | null | undefined {
  const [width, setWidth] = useState<{ file: Blob; pt: number | null } | null>(null);
  useEffect(() => {
    const shown = { still: true };
    void (async () => {
      let pt: number | null;
      try {
        pt = widestPage(await pdfText(new Uint8Array(await file.slice(0, READ_BYTES).arrayBuffer())));
      } catch { pt = null; } // a file it cannot read: a Letter page is taken
      if (shown.still) setWidth({ file, pt });
    })();
    return () => { shown.still = false; };
  }, [file]);
  return width?.file === file ? width.pt : undefined;
}

/** file: the PDF itself, which url is the page-local address of. */
export function PdfFrame({ url, file, title, className }: { url: string; file: Blob; title: string; className: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const pagePt = usePageWidth(file);
  const [zoom, setZoom] = useState<number | null>(null); // known once the frame is laid out and the page measured
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el || pagePt === undefined) return undefined;
    const fit = () => { setZoom(pdfZoom(el.clientWidth, pagePt ?? undefined)); };
    if (zoom === null) { fit(); return undefined; }
    if (typeof ResizeObserver === "undefined") return undefined;
    let later: ReturnType<typeof setTimeout> | undefined;
    // Hidden (a tab behind the one shown) it has no width: it keeps its zoom, and so its place in the PDF, for when it is shown again.
    const refit = () => { if (el.clientWidth > 0) fit(); };
    const sized = new ResizeObserver(() => { clearTimeout(later); later = setTimeout(refit, RESIZE_SETTLE_MS); });
    sized.observe(el);
    return () => { clearTimeout(later); sized.disconnect(); };
  }, [zoom, pagePt]);
  // A new frame for a new zoom: the browser's viewer reads it only when it opens the PDF.
  return <iframe key={zoom ?? "sizing"} ref={frame} className={className} title={title}
    src={zoom === null ? undefined : `${url}#navpanes=0&zoom=${String(zoom)}`} />;
}

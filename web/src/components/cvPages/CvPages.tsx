// A CV's own pages, drawn inside HyPlug beside a list: there at once, at the
// zoom wanted, with the searched words marked on them, text to select and links
// that open. Only the pages near the one read are drawn; the others keep their
// place. A file it cannot draw is handed back (onFail), to be shown as before.
import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useDebounced } from "../useDebounced";
import { type Box, findPlaces, type Place } from "./cvMarks";
import { closePdf, openPdf, type PdfDoc, type PdfPage, pdfLibrary, PIXELS } from "./pdfDoc";
import { endOfWords, useSteadySelection } from "./steadySelection";
import "./cv-pages.css";

type Sheet = { page: PdfPage; width: number; height: number }; // at 100 %, in pixels
/** The largest canvas (pixels): more than a page at 150 % on a sharp screen, less than a browser refuses. */
const MOST_PIXELS = 16_000_000;
/** The space beside the pages (px): the grey around them, both sides. */
const AROUND = 28;

/** What was found of the searched words: one word per place, in reading order; written: the pages hold words at all (a scan holds none). */
export type Marks = { places: string[]; written: boolean };

/** Give it a new key for a new file: it starts again at the first page. */
export function CvPages({ file, title, zoom, most, words, at, asked = 0, onPages, onMarks, onZoom, onFail }: {
  /** A PDF. */
  file: Blob;
  /** Whose CV it is, read out: "CV of Dana Lim". */
  title: string;
  /** 1: its real size. None: as wide as the space there is, up to `most`. */
  zoom: number | null;
  most: number;
  /** The words to mark, in small letters (as the server marked them). */
  words: readonly string[];
  /** Which marked place to bring into view (-1: none yet). */
  at: number;
  /** How often a place was asked for: the same one again is brought back into view. */
  asked?: number;
  onPages?: (count: number) => void;
  onMarks?: (marks: Marks) => void;
  /** The zoom it is shown at. */
  onZoom?: (zoom: number) => void;
  onFail: (e: unknown) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const tell = useRef({ onPages, onMarks, onZoom, onFail });
  useEffect(() => { tell.current = { onPages, onMarks, onZoom, onFail }; });
  const [sheets, setSheets] = useState<Sheet[]>([]);
  useEffect(() => {
    const shown: { still: boolean; doc?: PdfDoc } = { still: true };
    const gone = () => !shown.still;
    void (async () => {
      try {
        const doc = await openPdf(file);
        if (gone()) { closePdf(doc); return; }
        shown.doc = doc;
        const pages = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
        if (gone()) return;
        setSheets(pages.map((page) => { const v = page.getViewport({ scale: PIXELS }); return { page, width: v.width, height: v.height }; }));
        tell.current.onPages?.(pages.length);
      } catch (e) { if (!gone()) tell.current.onFail(e); }
    })();
    return () => { shown.still = false; if (shown.doc) closePdf(shown.doc); };
  }, [file]);

  const room = useRoom(area);
  const widest = Math.max(...sheets.map((s) => s.width), 1);
  const scale = zoom ?? Math.max(0.3, Math.min(most, Math.floor(((room - AROUND) / widest) * 100) / 100));
  const shown = sheets.length > 0 && room > 0;
  useEffect(() => { if (shown) tell.current.onZoom?.(scale); }, [shown, scale]);
  useSamePlace(area, scale);
  useSteadySelection(area);
  const near = useNear(area, shown ? sheets.length : 0);
  const places = usePlaces(sheets, words, (marks) => { tell.current.onMarks?.(marks); });
  useEffect(() => {
    const box = area.current, mark = box?.querySelector(`[data-place="${String(at)}"]`);
    if (!box || !mark) return;
    const top = box.scrollTop + mark.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
    box.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [at, asked]);

  return (
    <div ref={area} className="cv-pages" role="document" aria-label={title} tabIndex={0} aria-busy={!shown || undefined}
      style={{ "--zoom": scale, "--total-scale-factor": scale * PIXELS } as CSSProperties}>
      {shown && sheets.map((s, i) => <SheetView key={i} sheet={s} n={i} scale={scale} near={near.has(i)} places={places} at={at} onFail={(e) => { tell.current.onFail(e); }} />)}
    </div>
  );
}

/** At 100 %, wherever the page is zoomed to. */
const boxed = (b: Box): CSSProperties => ({
  left: `calc(var(--zoom) * ${b.left.toFixed(2)}px)`, top: `calc(var(--zoom) * ${b.top.toFixed(2)}px)`,
  width: `calc(var(--zoom) * ${b.width.toFixed(2)}px)`, height: `calc(var(--zoom) * ${b.height.toFixed(2)}px)`,
});

function SheetView({ sheet, n, scale, near, places, at, onFail }: {
  sheet: Sheet; n: number; scale: number; near: boolean; places: readonly Place[]; at: number; onFail: (e: unknown) => void;
}) {
  const { page } = sheet;
  const paper = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const settled = useDebounced(scale, 150); // drawn again once the zoom holds still; stretched meanwhile
  const fail = useRef(onFail);
  useEffect(() => { fail.current = onFail; });
  useEffect(() => {
    const holder = paper.current;
    if (!near || !holder) return undefined;
    const viewport = page.getViewport({ scale: settled * PIXELS });
    const sharp = Math.min(window.devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / (viewport.width * viewport.height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width * sharp);
    canvas.height = Math.floor(viewport.height * sharp);
    const drawing = page.render({ canvas, viewport, transform: [sharp, 0, 0, sharp, 0, 0] });
    let on = true;
    drawing.promise.then(() => { if (on) holder.replaceChildren(canvas); }, (e: unknown) => { if (on) fail.current(e); });
    return () => { on = false; drawing.cancel(); };
  }, [page, near, settled]);
  // Far from the page read: its picture is let go of (a page on a sharp screen takes some 15 MB).
  useEffect(() => { if (!near) paper.current?.replaceChildren(); }, [near]);
  useEffect(() => {
    const holder = text.current;
    if (!near || !holder) return undefined;
    let layer: { cancel: () => void } | null = null;
    let on = true;
    void pdfLibrary().then(({ pdfjs }) => {
      if (!on) return undefined;
      const made = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: holder, viewport: page.getViewport({ scale: PIXELS }) });
      layer = made;
      return made.render().then(() => { if (on) holder.append(endOfWords()); });
    }).catch(() => undefined); // only its words to select are missing
    void page.getAnnotations().then((all) => { if (on) setLinks(linksOf(all as Annotation[], page)); }, () => undefined);
    return () => { on = false; layer?.cancel(); holder.replaceChildren(); };
  }, [page, near]);
  return (
    <div className="cv-sheet" data-page={n} style={{ width: `calc(var(--zoom) * ${String(sheet.width)}px)`, height: `calc(var(--zoom) * ${String(sheet.height)}px)` }}>
      <div ref={paper} className="cv-paper" />
      {places.map((p, i) => p.page === n && p.boxes.map((b, j) => (
        <span key={`${String(i)} ${String(j)}`} className={`cv-mark${i === at ? " cur" : ""}`} data-place={j === 0 ? i : undefined} style={boxed(b)} />
      )))}
      <div ref={text} className="cv-words" />
      {links.map((l, i) => <a key={i} className="cv-link" href={l.url} target="_blank" rel="noopener noreferrer" aria-label={l.url.replace(/^(mailto|tel):/, "")} style={boxed(l.box)} />)}
    </div>
  );
}

type Annotation = { subtype?: string; url?: string; rect?: number[] };
type Link = { url: string; box: Box };
/** The page's links to a website, an email address or a phone number. */
function linksOf(all: Annotation[], page: PdfPage): Link[] {
  const view = page.getViewport({ scale: PIXELS });
  return all.flatMap((a) => {
    if (a.subtype !== "Link" || !a.rect || !a.url || !/^(https?|mailto|tel):/i.test(a.url)) return [];
    const [x1 = 0, y1 = 0] = view.convertToViewportPoint(a.rect[0] ?? 0, a.rect[1] ?? 0) as number[];
    const [x2 = 0, y2 = 0] = view.convertToViewportPoint(a.rect[2] ?? 0, a.rect[3] ?? 0) as number[];
    return [{ url: a.url, box: { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) } }];
  });
}

/** How wide the space for the pages is (0 while it is hidden: then it keeps the last). */
function useRoom(area: RefObject<HTMLDivElement | null>): number {
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return undefined;
    const read = () => { if (el.clientWidth > 0) setRoom(el.clientWidth); };
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const sized = new ResizeObserver(read);
    sized.observe(el);
    return () => { sized.disconnect(); };
  }, [area]);
  return room;
}

/** Zoomed, the same lines stay in view. */
function useSamePlace(area: RefObject<HTMLDivElement | null>, scale: number) {
  const before = useRef(scale);
  useLayoutEffect(() => {
    const el = area.current, was = before.current;
    before.current = scale;
    if (el && was !== scale && el.scrollTop > 0) el.scrollTo({ top: (el.scrollTop / was) * scale });
  }, [area, scale]);
}

/** The pages in view and about a screen's height around it. */
function useNear(area: RefObject<HTMLDivElement | null>, count: number): ReadonlySet<number> {
  const [near, setNear] = useState<ReadonlySet<number>>(new Set([0]));
  useEffect(() => {
    const el = area.current;
    if (!el || count === 0 || typeof IntersectionObserver === "undefined") return undefined;
    const seen = new IntersectionObserver((entries) => {
      setNear((now) => {
        const next = new Set(now);
        for (const e of entries) {
          const page = Number((e.target as HTMLElement).dataset.page);
          if (e.isIntersecting) next.add(page); else next.delete(page);
        }
        return next;
      });
    }, { root: el, rootMargin: "100% 0px" });
    for (const sheet of el.querySelectorAll("[data-page]")) seen.observe(sheet);
    return () => { seen.disconnect(); };
  }, [area, count]);
  return near;
}

/** Where the words stand, over all pages (so Next place goes through the whole CV). */
function usePlaces(sheets: Sheet[], words: readonly string[], onMarks: (marks: Marks) => void): readonly Place[] {
  const wanted = words.join("\n");
  const [found, setFound] = useState<{ wanted: string; places: Place[] }>({ wanted: "", places: [] });
  const tell = useRef(onMarks);
  useEffect(() => { tell.current = onMarks; });
  useEffect(() => {
    if (sheets.length === 0 || wanted === "") return undefined;
    let on = true;
    void pdfLibrary()
      .then(({ pdfjs }) => findPlaces(sheets.map((s) => s.page), new Set(wanted.split("\n")), pdfjs.OPS, PIXELS, () => on))
      .then(({ places, written }) => {
        if (!on) return;
        setFound({ wanted, places });
        tell.current({ places: places.map((p) => p.word), written });
      }, () => undefined); // the CV is shown, its words are not marked
    return () => { on = false; };
  }, [sheets, wanted]);
  return found.wanted === wanted ? found.places : NONE;
}
const NONE: readonly Place[] = [];

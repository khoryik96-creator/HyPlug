// A received message as it was written: its own fonts, colours, tables and
// pictures, in a frame of its own so its styles stay inside it. The server
// has already removed anything that runs; the frame allows no scripts
// either. Pictures from the web load as in Outlook, except in Junk Email,
// where they wait until the person asks (a sender cannot tell it was opened).
// Keys pressed in the message stay in its frame; Escape is handed on to the
// page, so that it closes an attachment previewed beside the message from
// there too.
import { useEffect, useMemo, useRef, useState } from "react";

// What a message leaves unsaid looks as in Outlook: its font, blue links, one
// line's height. Words break only when one is wider than the message (a long
// link), never to squeeze a table's columns: a wide table scrolls sideways.
// The room at each side is a browser's: Word sets a table 5.4pt to the left of
// the text, and what is left of the frame cannot be scrolled to.
const FRAME_STYLE = `
  html { color-scheme: light; overflow-x: auto; }
  body { margin: 0; padding: 2px 8px; box-sizing: border-box; color: #000; background: #fff; overflow-wrap: break-word;
    font: 11pt/normal Aptos, Calibri, Carlito, "Segoe UI", system-ui, -apple-system, "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif; }
  img { max-width: 100%; }
  img[data-hp-src] { display: inline-block; min-width: 24px; min-height: 16px; background: #f1eef8; border: 1px dashed #d0c7e8; }
  pre { white-space: pre-wrap; }
  a { color: #0563c1; }
  @media (max-width: 480px) { table { max-width: 100%; } }
`;

// The frame is made as tall as the message, so the message may not take its height from the frame
// (newsletters write html, body { height: 100% }): it would never fit, or grow for ever. Nor may its page
// hide what is wider than the pane: the page (html) scrolls to it.
const OWN_HEIGHT = "height:auto!important;min-height:0!important;max-height:none!important;width:auto!important;display:block!important;float:none!important";
const BODY_STYLE = `${OWN_HEIGHT};overflow:visible!important`, PAGE_STYLE = `${OWN_HEIGHT};overflow:auto!important`;

/** A link or code of 40 characters or more in a table's cell may break anywhere, so its column is not made as wide as it is. */
function breakLongWords(doc: Document) {
  const texts = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const long: Text[] = [];
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (/[!-~]{40}/.test(text.data) && text.parentElement?.closest("td, th")) long.push(text);
  }
  for (const text of long) {
    text.replaceWith(...text.data.split(/([!-~]{40,})/).map((piece, i) => {
      if (i % 2 === 0) return piece;
      const word = doc.createElement("span");
      word.setAttribute("style", "overflow-wrap:anywhere");
      word.textContent = piece;
      return word;
    }));
  }
}

const PER_UNIT: Record<string, number> = { px: 1, pt: 4 / 3, in: 96, cm: 37.8 };

/** One side of a picture in pixels, as its style or else its attribute says; 0 when neither says (auto, 100%). */
function sideOf(img: HTMLImageElement, side: "width" | "height"): number {
  const styled = /^([\d.]+)(px|pt|in|cm)$/.exec(img.style[side]);
  if (styled) return Number(styled[1]) * (PER_UNIT[styled[2] ?? "px"] ?? 1);
  if (side === "height" && img.style.height) return 0; // height: auto outweighs the attribute
  return Number(/^\s*(\d+(?:\.\d+)?)(?![\d.%])/.exec(img.getAttribute(side) ?? "")?.[1] ?? 0);
}

/**
 * A picture given both its sizes keeps its shape when the pane is narrower than it (and a spacer its height). One given
 * its height alone is that high, as wide as its shape makes it: never squeezed, and never as large as its file.
 */
function keepShape(img: HTMLImageElement) {
  const width = sideOf(img, "width"), height = sideOf(img, "height");
  const add = (style: string) => { img.setAttribute("style", [img.getAttribute("style"), style].filter(Boolean).join(";")); };
  if (width && height) add(`height:auto;aspect-ratio:${String(width)}/${String(height)}`);
  else if (height && /^(auto)?$/.test(img.style.width || (img.getAttribute("width") ?? ""))) add("object-fit:contain;object-position:left");
}

/** The message's HTML as the frame's page, with the held-back web pictures shown (or not). */
export function frameDocument(html: string, showPictures: boolean): string {
  // Read as a page of its own first (nothing runs or loads): the message's body tag gives its class and style.
  const doc = new DOMParser().parseFromString(`<!doctype html><head></head><body>${html}</body>`, "text/html");
  if (showPictures) {
    doc.querySelectorAll<HTMLImageElement>("img[data-hp-src]").forEach((img) => {
      const src = img.getAttribute("data-hp-src") ?? "";
      if (src.startsWith("https://")) img.setAttribute("src", src);
      img.removeAttribute("data-hp-src");
    });
  }
  doc.querySelectorAll("img").forEach(keepShape);
  breakLongWords(doc);
  doc.body.setAttribute("style", `${doc.body.getAttribute("style") ?? ""};${BODY_STYLE}`);
  return `<!doctype html><html style="${PAGE_STYLE}"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><base target="_blank"><style>${FRAME_STYLE}</style></head>${doc.body.outerHTML}</html>`;
}

/** How tall the frame must be for the whole message to show, with its sideways scrollbar when a table is wider than the pane. */
export function messageHeight(frame: HTMLIFrameElement): number {
  const page = frame.contentDocument?.documentElement, body = frame.contentDocument?.body;
  if (!page || !body) return 60;
  const scrollbar = Math.max(0, frame.clientHeight - page.clientHeight);
  return Math.max(60, Math.ceil(Math.max(page.getBoundingClientRect().height, body.offsetTop + body.scrollHeight)) + scrollbar + 8);
}

export function OutlookMessageFrame({ html, blockedImages, title, holdPictures = false }: {
  html: string; blockedImages: number; title: string; holdPictures?: boolean;
}) {
  const [showPictures, setShowPictures] = useState(!holdPictures);
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(160);
  const doc = useMemo(() => frameDocument(html, showPictures), [html, showPictures]);

  // The frame is as tall as the message, so the reading pane scrolls as one.
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    let observer: ResizeObserver | undefined;
    const fit = () => {
      const body = el.contentDocument?.body;
      if (!body) return;
      setHeight(messageHeight(el));
      if (!observer && typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(() => { setHeight(messageHeight(el)); });
        observer.observe(body);
      }
    };
    el.addEventListener("load", fit);
    fit();
    // The page hears Escape as if it were pressed on the frame (the listener is the page's: nothing in the frame runs).
    let keys: Document | null = null;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (!el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: event.code, bubbles: true, cancelable: true }))) event.preventDefault();
    };
    const listen = () => {
      const inside = el.contentDocument;
      if (!inside || inside === keys) return;
      keys?.removeEventListener("keydown", escape);
      inside.addEventListener("keydown", escape);
      keys = inside;
    };
    el.addEventListener("load", listen);
    listen();
    return () => {
      el.removeEventListener("load", fit); el.removeEventListener("load", listen);
      keys?.removeEventListener("keydown", escape); observer?.disconnect();
    };
  }, [doc]);

  return (
    <>
      {blockedImages > 0 && !showPictures && (
        <p className="outlook-blocked" role="note">
          <span>This message is in Junk Email: its pictures from the web were not loaded.</span>
          <button type="button" className="link" onClick={() => { setShowPictures(true); }}>Show pictures</button>
        </p>
      )}
      {/* allow-same-origin without allow-scripts: nothing in it runs; the page only measures its height. */}
      <iframe ref={frame} className="outlook-frame" title={title} srcDoc={doc} style={{ height }}
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" />
    </>
  );
}

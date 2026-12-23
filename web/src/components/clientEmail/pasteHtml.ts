// What a paste puts in a message (1.208.1): the clipboard's HTML through an
// allowlist, so a table copied from an earlier email (a salary table HyPlug
// put in, in the reading pane or in Outlook) comes in as a table, with its
// lines, spacing and plain formatting. Everything else is left out: scripts,
// style sheets, Word's markup, classes, ids, event attributes, pictures,
// hidden text, other styles (fonts, colours), and HyPlug's own marks
// (data-field: a pasted salary is words, never a field the message counts as
// put in by HyPlug). The server cleans the message again when it is saved
// (emails/html.go), and allows all that is kept here.
// A signature's paste (Look, 1.254.6) keeps its fonts, colours, lines and
// pictures too: how it looks is what is being copied (pasteLook). Only the
// box that takes pictures asks for it: every other paste is as it was.
import { tight, writeLook } from "./pasteLook";
import { declarations, keptStyle, PART, ZERO } from "./pasteStyles";
import { insertHtml } from "./richText";

/** Keep how it looks as well (a signature): fonts, colours, sizes, and each picture as `picture` gives it back (null: left out). */
export type Look = { picture: (img: Element, doc: Document) => Element | null };

/** Kept as they are (their allowed attributes and styles only). */
const KEEP = new Set(["TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "P", "BR", "B", "STRONG", "I", "EM", "U", "UL", "OL", "LI", "DIV"]);
/** Kept as another element: headings as paragraphs, other blocks as plain containers. */
const RENAME: Record<string, string> = {
  H1: "P", H2: "P", H3: "P", H4: "P", H5: "P", H6: "P", TFOOT: "TBODY",
  BLOCKQUOTE: "DIV", SECTION: "DIV", ARTICLE: "DIV", HEADER: "DIV", FOOTER: "DIV", MAIN: "DIV", ASIDE: "DIV",
  NAV: "DIV", PRE: "DIV", ADDRESS: "DIV", CENTER: "DIV", FIGURE: "DIV", FIGCAPTION: "DIV", DL: "DIV", DT: "DIV", DD: "DIV",
};
/** Left out with all they hold (anything else not kept is unwrapped: its words stay). */
const DROP = new Set([
  "SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "IFRAME", "FRAME", "FRAMESET", "OBJECT", "EMBED", "APPLET", "HEAD", "TITLE",
  "META", "LINK", "BASE", "SVG", "MATH", "IMG", "PICTURE", "VIDEO", "AUDIO", "SOURCE", "TRACK", "CANVAS", "MAP", "AREA",
  "INPUT", "TEXTAREA", "SELECT", "OPTION", "BUTTON", "HR", "COLGROUP", "COL", "XML", "DIALOG",
]);

const SPAN = /^[1-9]\d{0,2}$/; // colspan, rowspan
const WIDTH = /^(?:\d{1,4}|100%|[1-9]?\d(?:\.\d+)?%)$/; // a cell's width attribute (as a resized column keeps it, or a part of the table)
const ALIGN = /^(?:left|center|right|justify)$/i;

/**
 * Not shown where it was copied from, nor anything it holds: left out with all
 * it holds (a mail's hidden preview text, Word's mso-hide, see-through or
 * invisible, no height with the rest cut off).
 */
function hidden(el: Element): boolean {
  const d = declarations(el.getAttribute("style") ?? "");
  const zero = (name: string) => ZERO.test(d.get(name) ?? "");
  return el.hasAttribute("hidden") || /^none\b/i.test(d.get("display") ?? "") || /^all\b/i.test(d.get("mso-hide") ?? "")
    || zero("opacity") || /^hidden\b/i.test(d.get("visibility") ?? "")
    || (zero("max-height") && /^hidden\b/i.test(d.get("overflow") ?? d.get("overflow-y") ?? ""));
}

/**
 * Its own words cannot be seen (no size, no height), but what it holds may
 * set its own (a responsive email's columns sit in a font-size: 0 wrapper):
 * only its own words are left out.
 */
function wordless(el: Element): boolean {
  const d = declarations(el.getAttribute("style") ?? "");
  return [d.get("font-size"), d.get("max-height")].some((v) => v !== undefined && ZERO.test(v));
}

/** The element's copy with only what is allowed on it; null: unwrap it (keep its words). */
function copyOf(el: Element, doc: Document, look: Look | undefined): Element | null {
  const tag = look && tight(el) ? "DIV" : RENAME[el.tagName] ?? el.tagName;
  const style = keptStyle(tag, el.getAttribute("style") ?? "", look !== undefined);
  if (tag === "A") {
    const href = el.getAttribute("href")?.trim() ?? "";
    if (!(look ? /^(?:https?:\/\/|mailto:|tel:)/i : /^(?:https:\/\/|mailto:)/i).test(href)) return null;
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    if (look && style) a.setAttribute("style", style);
    return a;
  }
  if (tag === "SPAN" || (look && tag === "FONT")) { // a plain container: kept only for its bold, italic or underline (and how it looks)
    if (!style) return null;
    const span = doc.createElement("span");
    span.setAttribute("style", style);
    return span;
  }
  if (!KEEP.has(tag) && !(look && tag === "HR")) return null;
  const out = doc.createElement(tag.toLowerCase());
  if (style) out.setAttribute("style", style);
  const attr = (name: string, pattern: RegExp) => {
    const value = el.getAttribute(name)?.trim();
    if (value && pattern.test(value)) out.setAttribute(name, value.toLowerCase());
  };
  if (tag === "TD" || tag === "TH") {
    attr("colspan", SPAN);
    attr("rowspan", SPAN);
    attr("width", WIDTH);
  }
  if (tag === "TABLE") attr("width", PART);
  if (tag === "TD" || tag === "TH" || tag === "P" || tag === "DIV") attr("align", ALIGN);
  return out;
}

const XHTML = "http://www.w3.org/1999/xhtml";

/** Left out with all it holds: what runs or loads, hidden, SVG and MathML (their styles and titles are no words), Word's o:p and VML shapes. */
const dropped = (el: Element, look: Look | undefined) => el.namespaceURI !== XHTML || (DROP.has(el.tagName) && !(look && el.tagName === "HR")) || el.tagName === "O:P" || el.tagName.startsWith("V:")
  || el.classList.contains("Apple-interchange-newline") /* the browser's mark of a copy ending at a line's end, not a line */ || hidden(el);

/** Copies what is allowed of `from`'s children into `to` (its own words too unless `wordless`). */
function copyChildren(from: Node, to: Node, doc: Document, look: Look | undefined, words = true): void {
  for (const node of from.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (words) to.appendChild(doc.createTextNode(node.textContent ?? ""));
      continue;
    }
    if (look && node instanceof Element && node.tagName === "IMG" && !hidden(node)) {
      const picture = look.picture(node, doc);
      if (picture) to.appendChild(picture);
      continue;
    }
    if (!(node instanceof Element) || dropped(node, look)) continue; // comments too
    const copy = copyOf(node, doc, look); // other namespaced tags (Word's st1:City) are unwrapped: their words stay
    copyChildren(node, copy ?? to, doc, look, !wordless(node));
    // Word's empty line, a paragraph holding only its own mark, is a line still (a bar of colour is not one).
    if (look && copy && /^(?:P|DIV)$/.test(node.tagName) && copy.childNodes.length === 0 && !/border-top/.test(copy.getAttribute("style") ?? "")) copy.appendChild(doc.createElement("br"));
    if (copy) to.appendChild(copy);
  }
}

/**
 * The clipboard's HTML as a message may hold it; "" when it holds nothing to
 * show (no words and no table), so the plain text is pasted instead.
 */
export function pastedHtml(clipboardHtml: string, look?: Look): string {
  if (!clipboardHtml.trim()) return "";
  const source = new DOMParser().parseFromString(clipboardHtml, "text/html");
  if (look) writeLook(source);
  const doc = document.implementation.createHTMLDocument("");
  const box = doc.createElement("div");
  copyChildren(source.body, box, doc, look);
  if (!box.textContent.trim() && !box.querySelector("table, img")) return "";
  return box.innerHTML.trim();
}

const MARK = "data-hp-pasted";

/** Whether nothing of the message stays beside what is pasted: it is empty, or all of it is selected. */
function takesAll(editor: HTMLElement): boolean {
  if (!editor.textContent.trim() && !editor.querySelector("img, table, hr")) return true;
  const sel = window.getSelection();
  const at = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
  if (!at || at.collapsed || !editor.contains(at.commonAncestorContainer)) return false;
  const before = document.createRange(), after = document.createRange();
  before.selectNodeContents(editor);
  before.setEnd(at.startContainer, at.startOffset);
  after.selectNodeContents(editor);
  after.setStart(at.endContainer, at.endOffset);
  return [before, after].every((r) => !r.toString().trim() && !r.cloneContents().querySelector("img, hr"));
}

/**
 * Puts what pastedHtml kept in at the cursor, as the browser puts words in
 * (Undo takes it out again), then gives each element back the styles it was
 * kept with: the browser's insertHTML drops each style that matches the
 * editor's (a table's border-collapse, a cell's text-align: left), and the
 * email sent would then draw doubled lines and centred headings in Outlook.
 * In the signature's box (EmailSignature), when nothing of the old signature
 * stays, nor does the font and colour of its first line, which the browser
 * keeps when the words go and would put around the new ones.
 */
export function pasteInto(editor: HTMLElement, html: string): void {
  if (editor.closest(".email-signature") && takesAll(editor)) {
    editor.innerHTML = "";
    window.getSelection()?.collapse(editor, 0);
  }
  const box = document.implementation.createHTMLDocument("").createElement("div");
  box.innerHTML = html;
  const styles: string[] = [];
  box.querySelectorAll("[style]").forEach((el) => { el.setAttribute(MARK, String(styles.length)); styles.push(el.getAttribute("style") ?? ""); });
  insertHtml(editor, box.innerHTML);
  editor.querySelectorAll(`[${MARK}]`).forEach((el) => {
    const style = styles[Number(el.getAttribute(MARK))];
    if (style) el.setAttribute("style", style);
    el.removeAttribute(MARK);
  });
}

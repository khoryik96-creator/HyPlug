// What a paste puts in a message (1.207.2): the clipboard's HTML through an
// allowlist, so a table copied from an earlier email (a salary table HyPlug
// put in, in the reading pane or in Outlook) comes in as a table, with its
// lines, spacing and plain formatting. Everything else is left out: scripts,
// style sheets, Word's markup, classes, ids, event attributes, pictures,
// hidden text, other styles (fonts, colours), and HyPlug's own marks
// (data-field: a pasted salary is words, never a field the message counts as
// put in by HyPlug). The server cleans the message again when it is saved
// (emails/html.go), and allows all that is kept here.
import { insertHtml } from "./richText";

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

const TABLE_STYLES = ["border", "border-collapse", "background-color"];
const CELL_STYLES = ["border", "padding", "width", "text-align", "vertical-align", "background-color", "font-weight", "font-style", "text-decoration"];
const TEXT_STYLES = ["text-align", "font-weight", "font-style", "text-decoration"];
const STYLES: Record<string, string[]> = { TABLE: TABLE_STYLES, TD: CELL_STYLES, TH: CELL_STYLES };

/** A style value that only draws: lengths, words, colours (rgb()/#hex); never url(), expression() or var(). */
const SAFE_VALUE = /^(?:[#\w.%\s,-]|(?:rgba?|hsla?)\([\d\s.,%/]+\))+$/i;
/** A colour on its own, as `background:` often carries it (taken as background-color). */
const COLOUR = /^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?)\([\d\s.,%/]+\)|[a-z]+)$/i;
const SPAN = /^[1-9]\d{0,2}$/; // colspan, rowspan
const WIDTH = /^\d{1,4}$/; // a cell's width attribute (as a resized column keeps it)
const ALIGN = /^(?:left|center|right|justify)$/i;

/** The declarations of a style attribute, by property (lower case). */
function declarations(style: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of style.split(";")) {
    const at = part.indexOf(":");
    if (at > 0) out.set(part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim());
  }
  return out;
}

/** Not shown where it was copied from (a mail's hidden preview text, Word's mso-hide). */
function hidden(el: Element): boolean {
  if (el.hasAttribute("hidden")) return true;
  const d = declarations(el.getAttribute("style") ?? "");
  const zero = (v: string | undefined) => v !== undefined && /^0(?:\.0*)?(?:px|pt|em|rem|%)?\s*(?:!important)?$/i.test(v);
  return /^none\b/i.test(d.get("display") ?? "") || /^hidden\b/i.test(d.get("visibility") ?? "")
    || /^all\b/i.test(d.get("mso-hide") ?? "") || zero(d.get("opacity")) || zero(d.get("font-size")) || zero(d.get("max-height"));
}

/** The styles kept on an element of this kind: only the allowed ones, with values that only draw. */
function keptStyle(tag: string, style: string): string {
  const allowed = STYLES[tag] ?? TEXT_STYLES;
  const d = declarations(style);
  const background = d.get("background");
  if (!d.has("background-color") && background && COLOUR.test(background)) d.set("background-color", background);
  const kept: string[] = [];
  for (const name of allowed) {
    const value = d.get(name)?.replace(/\s*!important$/i, "");
    if (value && value.length <= 80 && SAFE_VALUE.test(value)) kept.push(`${name}: ${value}`);
  }
  return kept.join("; ");
}

/** The element's copy with only what is allowed on it; null: unwrap it (keep its words). */
function copyOf(el: Element, doc: Document): Element | null {
  const tag = RENAME[el.tagName] ?? el.tagName;
  const style = keptStyle(tag, el.getAttribute("style") ?? "");
  if (tag === "A") {
    const href = el.getAttribute("href")?.trim() ?? "";
    if (!/^(?:https:\/\/|mailto:)/i.test(href)) return null;
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    return a;
  }
  if (tag === "SPAN") { // a plain container: kept only for its bold, italic or underline
    if (!style) return null;
    const span = doc.createElement("span");
    span.setAttribute("style", style);
    return span;
  }
  if (!KEEP.has(tag)) return null;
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
  if (tag === "TD" || tag === "TH" || tag === "P" || tag === "DIV") attr("align", ALIGN);
  return out;
}

/** Copies what is allowed of `from`'s children into `to`. */
function copyChildren(from: Node, to: Node, doc: Document): void {
  for (const node of from.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      to.appendChild(doc.createTextNode(node.textContent ?? ""));
      continue;
    }
    if (!(node instanceof Element) || DROP.has(node.tagName) || node.tagName.includes(":") || hidden(node)) continue; // comments, Word's o:p
    if (node.classList.contains("Apple-interchange-newline")) continue; // the browser's mark of a copy ending at a line's end, not a line
    const copy = copyOf(node, doc);
    copyChildren(node, copy ?? to, doc);
    if (copy) to.appendChild(copy);
  }
}

/**
 * The clipboard's HTML as a message may hold it; "" when it holds nothing to
 * show (no words and no table), so the plain text is pasted instead.
 */
export function pastedHtml(clipboardHtml: string): string {
  if (!clipboardHtml.trim()) return "";
  const source = new DOMParser().parseFromString(clipboardHtml, "text/html");
  const doc = document.implementation.createHTMLDocument("");
  const box = doc.createElement("div");
  copyChildren(source.body, box, doc);
  if (!box.textContent.trim() && !box.querySelector("table")) return "";
  return box.innerHTML.trim();
}

/**
 * Puts what pastedHtml kept in at the cursor. Words and plain formatting go in
 * as the browser puts them (Undo takes them out); a table goes in as it is,
 * because the browser's insertHTML drops each style that matches the
 * editor's (its border-collapse, a cell's text-align: left), and the email
 * sent then draws doubled lines and centred headings in Outlook. A paragraph
 * it lands in is split around it (a table cannot be inside a paragraph); with
 * nothing after it, an empty line follows, to type on.
 */
export function pasteInto(editor: HTMLElement, html: string): void {
  const sel = window.getSelection();
  const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
  if (!/<table\b/i.test(html) || !range || !editor.contains(range.commonAncestorContainer)) {
    insertHtml(editor, html);
    return;
  }
  range.deleteContents();
  const fragment = range.createContextualFragment(html);
  const last = fragment.lastChild;
  if (!last) return;
  const start = range.startContainer;
  const paragraph = (start instanceof Element ? start : start.parentElement)?.closest("p, h1, h2, h3, h4, h5, h6");
  if (paragraph && editor.contains(paragraph) && paragraph !== editor) {
    const tail = document.createRange();
    tail.setStart(range.startContainer, range.startOffset);
    tail.setEnd(paragraph, paragraph.childNodes.length);
    const after = paragraph.cloneNode(false) as Element;
    after.append(tail.extractContents());
    paragraph.after(fragment);
    if (after.textContent.trim() || after.querySelector("img, table")) last.after(after);
    if (!paragraph.textContent.trim() && !paragraph.querySelector("img, table")) paragraph.remove();
  } else {
    range.insertNode(fragment);
  }
  let caret: Node = last;
  if (!last.nextSibling && last instanceof Element && last.tagName === "TABLE") {
    const line = document.createElement("p");
    line.append(document.createElement("br"));
    last.after(line);
    caret = line;
  }
  const at = document.createRange();
  if (caret === last) at.setStartAfter(last);
  else at.setStart(caret, 0);
  at.collapse(true);
  sel?.removeAllRanges();
  sel?.addRange(at);
}

// What a paste puts in a message (1.208.1): the clipboard's HTML through an
// allowlist, so a table copied from an earlier email (a salary table HyPlug
// put in, in the reading pane or in Outlook) comes in as a table, with its
// lines, spacing and plain formatting. Everything else is left out: scripts,
// style sheets, Word's markup, classes, ids, event attributes, pictures,
// hidden text, other styles (fonts, colours), and HyPlug's own marks
// (data-field: a pasted salary is words, never a field the message counts as
// put in by HyPlug). The server cleans the message again when it is saved
// (emails/html.go), and allows all that is kept here.
// A signature's paste (Look, 1.254.6) keeps its fonts, colours and pictures
// too: how it looks is what is being copied.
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

// Each side's line as well as the shorthand (1.228.1): Outlook keeps a table's lines that way.
const SIDES = ["border-top", "border-right", "border-bottom", "border-left", "border-color", "border-style", "border-width"];
const TABLE_STYLES = ["border", ...SIDES, "border-collapse", "background-color"];
const CELL_STYLES = ["border", ...SIDES, "padding", "width", "text-align", "vertical-align", "background-color", "font-weight", "font-style", "text-decoration"];
const TEXT_STYLES = ["text-align", "font-weight", "font-style", "text-decoration"];
const LOOK_STYLES = ["color", "background-color", "font-family", "font-size", "line-height", "margin-left", "padding-left"];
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

const ZERO = /^0(?:\.0*)?(?:px|pt|em|rem|cm|mm|in|%)?\s*(?:!important)?$/i;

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

/** Outlook's and Word's system colours, which the server does not take (their lines would be lost when saved): as drawn. */
const systemColours = (value: string) => value
  .replace(/\b(?:windowtext|windowframe|buttontext|captiontext|menutext|infotext|auto)\b/gi, "black")
  .replace(/\b(?:window|buttonface|threedface)\b/gi, "white");

/** The styles kept on an element of this kind: only the allowed ones, with values that only draw. */
function keptStyle(tag: string, style: string, look: Look | undefined): string {
  const allowed = [...new Set([...(STYLES[tag] ?? TEXT_STYLES), ...(look && tag !== "TABLE" ? LOOK_STYLES : [])])];
  const d = declarations(style);
  const background = d.get("background");
  if (!d.has("background-color") && background && COLOUR.test(background)) d.set("background-color", background);
  const kept: string[] = [];
  for (const name of allowed) {
    let value = d.get(name)?.replace(/\s*!important$/i, "");
    if (name === "font-family") value = value?.replace(/["']/g, ""); // "Segoe UI" is a name without its quotes too
    if (value && value.length <= 80 && SAFE_VALUE.test(value)) kept.push(`${name}: ${name === "border" || name === "background-color" ? systemColours(value) : value}`);
  }
  return kept.join("; ");
}

/** The element's copy with only what is allowed on it; null: unwrap it (keep its words). */
function copyOf(el: Element, doc: Document, look: Look | undefined): Element | null {
  const tag = look && el.tagName === "P" && tight(el) ? "DIV" : RENAME[el.tagName] ?? el.tagName;
  const style = keptStyle(tag, el.getAttribute("style") ?? "", look);
  if (tag === "A") {
    const href = el.getAttribute("href")?.trim() ?? "";
    if (!(look ? /^(?:https?:\/\/|mailto:|tel:)/i : /^(?:https:\/\/|mailto:)/i).test(href)) return null;
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    if (look && style) a.setAttribute("style", style);
    return a;
  }
  if (tag === "FONT" && look) { // an older mail app's fonts and colours, as styles
    const span = doc.createElement("span");
    const d = [["color", el.getAttribute("color")], ["font-family", el.getAttribute("face")]].filter((x) => x[1]).map(([k, v]) => `${k ?? ""}: ${v ?? ""}`);
    span.setAttribute("style", [keptStyle("SPAN", d.join(";"), look), style].filter(Boolean).join("; "));
    return span;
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

/** A paragraph without room around it, as Outlook's and Word's are: a line here, or a signature's lines would stand far apart. */
function tight(el: Element): boolean {
  if (/(?:^|\s)Mso(?:Normal|NoSpacing|PlainText|AutoSig)\b/.test(el.getAttribute("class") ?? "")) return true;
  const d = declarations(el.getAttribute("style") ?? "");
  const all = (d.get("margin") ?? "").split(/\s+/);
  const sides = [d.get("margin-top") ?? all[0], d.get("margin-bottom") ?? all[2] ?? all[0]];
  return sides.every((v) => v !== undefined && ZERO.test(v));
}

const XHTML = "http://www.w3.org/1999/xhtml";

/** Left out with all it holds: what runs or loads, hidden, SVG and MathML (their styles and titles are no words), Word's o:p and VML shapes. */
const dropped = (el: Element) => el.namespaceURI !== XHTML || DROP.has(el.tagName) || el.tagName === "O:P" || el.tagName.startsWith("V:")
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
    if (!(node instanceof Element) || dropped(node)) continue; // comments too
    const copy = copyOf(node, doc, look); // other namespaced tags (Word's st1:City) are unwrapped: their words stay
    copyChildren(node, copy ?? to, doc, look, !wordless(node));
    // Word's empty line, a paragraph holding only its own mark, is a line still.
    if (look && copy && /^(?:P|DIV)$/.test(node.tagName) && copy.childNodes.length === 0) copy.appendChild(doc.createElement("br"));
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
  const doc = document.implementation.createHTMLDocument("");
  const box = doc.createElement("div");
  copyChildren(source.body, box, doc, look);
  if (!box.textContent.trim() && !box.querySelector("table, img")) return "";
  return box.innerHTML.trim();
}

const MARK = "data-hp-pasted";

/**
 * Puts what pastedHtml kept in at the cursor, as the browser puts words in
 * (Undo takes it out again), then gives each element back the styles it was
 * kept with: the browser's insertHTML drops each style that matches the
 * editor's (a table's border-collapse, a cell's text-align: left), and the
 * email sent would then draw doubled lines and centred headings in Outlook.
 */
export function pasteInto(editor: HTMLElement, html: string): void {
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

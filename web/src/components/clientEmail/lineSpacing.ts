// Line spacing in the message, as Outlook's: 1.0 to 3.0 lines, and the space
// before and after a paragraph (1.262.0). Written as Outlook on the web and
// the new Outlook write it, which every mail app draws: a paragraph's
// line-height as a plain number (one line is 1.2 of the letters' size, so 1.5
// lines is 1.8), so bigger words in it get more room; single spacing is no
// line-height at all. Outlook on Windows goes by margins on paragraphs and
// list items only, so a line that gets space becomes a <p>.
import { beside, BLOCKS, emptyLine, isBlock, keepSelection, type Paragraph, paragraphsAt, wrap } from "./paragraphs";

const ONE_LINE = 1.2;
export const SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3];
export const spacingName = (lines: number) => (Number.isInteger(lines) ? lines.toFixed(1) : String(lines));
const PARAGRAPH_SPACE = "12pt"; // a <p>'s own at the usual size

export type Side = "before" | "after";

/** The line-height el is drawn with, from itself or what it is in; "normal" when none says. */
export function heightOf(el: HTMLElement | null, box: HTMLElement): string {
  for (let at = el; at && at !== box; at = at.parentElement) {
    const said = at.style.lineHeight;
    if (said && said !== "inherit") return said === "initial" ? "normal" : said;
  }
  return "normal";
}

/** A line-height in lines: Word's per cent are of a line, a plain number is of the letters' size; one in points is neither. */
function linesOf(height: string): number | null {
  if (height === "normal") return 1;
  const m = /^([\d.]+)(%?)$/.exec(height);
  if (!m) return null;
  const lines = m[2] ? Number(m[1]) / 100 : Number(m[1]) / ONE_LINE;
  return SPACINGS.find((s) => Math.abs(s - lines) < 0.03) ?? Math.round(lines * 100) / 100;
}

/** The lines' spacing where the caret or selection is; null when it is not the same all over, or is a fixed height. */
export function lineSpacingAt(box: HTMLElement, selection: Range | null): number | null {
  const found = new Set(paragraphsAt(box, selection).map((p) => linesOf(heightOf(p.el, box))));
  return found.size === 0 ? 1 : found.size === 1 ? [...found][0] ?? null : null;
}

function tidy(el: Element) { if (el.getAttribute("style") === "") el.removeAttribute("style"); }

/** Sets the lines' spacing of the caret's paragraph, or of all selected; gives the selection back. */
export function setLineSpacing(box: HTMLElement, selection: Range | null, lines: number): Range | null {
  const paragraphs = paragraphsAt(box, selection);
  if (paragraphs.length === 0) { // nothing written yet: a line with it, for what comes
    const line = emptyLine();
    box.replaceChildren(line);
    setHeight(line, box, lines);
    const caret = document.createRange();
    caret.setStart(line, 0);
    return caret;
  }
  const restore = selection && keepSelection(selection);
  const chosen = paragraphs.map((p) => (p.run ? wrap(p.run, "div") : p.el));
  const set = new Set(chosen);
  // A list inside an item that is not chosen too keeps the spacing it is drawn with.
  const others = chosen.flatMap((el) => [...el.children].filter(isBlock)).filter((inner) => !allChosen(inner, box, set)).map((inner) => ({ inner, was: heightOf(inner, box) }));
  for (const el of chosen) setHeight(el, box, lines);
  for (const { inner, was } of others) if (heightOf(inner, box) !== was) inner.style.lineHeight = was;
  return restore?.() ?? null;
}

const allChosen = (el: HTMLElement, box: HTMLElement, chosen: Set<HTMLElement>) => {
  const all = document.createRange();
  all.selectNodeContents(el);
  return paragraphsAt(box, all).every((p) => !p.run && chosen.has(p.el));
};

function setHeight(el: HTMLElement, box: HTMLElement, lines: number) {
  // Its words' own (Word puts one on spans too) would still show.
  el.querySelectorAll<HTMLElement>("[style*='line-height']").forEach((inner) => {
    if (inner.closest(BLOCKS) !== el) return;
    inner.style.removeProperty("line-height");
    tidy(inner);
  });
  el.style.removeProperty("line-height");
  if (lines !== 1) el.style.lineHeight = String(Math.round(lines * ONE_LINE * 100) / 100);
  else if (linesOf(heightOf(el, box)) !== 1) el.style.lineHeight = "normal";
  tidy(el);
}

/** Whether el has room of its own on that side: what it says, else what mail apps give a paragraph, a heading or a list. */
function hasMargin(el: HTMLElement, side: "top" | "bottom"): boolean {
  const said = el.style.getPropertyValue(`margin-${side}`);
  if (said && said !== "auto") return parseFloat(said) > 0;
  if (/^(?:UL|OL)$/.test(el.tagName)) return !el.parentElement?.closest("ul, ol");
  return /^(?:P|H[1-6]|BLOCKQUOTE|PRE|DL)$/.test(el.tagName);
}

/** Everything whose margins make the gap on that side of the paragraph (the widest is what shows): it, what it is the edge of, and what comes next. */
function atGap(paragraph: Paragraph, box: HTMLElement, side: Side): { el: HTMLElement; edge: "top" | "bottom" }[] {
  const near = side === "after" ? "bottom" as const : "top" as const, far = side === "after" ? "top" as const : "bottom" as const;
  const out: { el: HTMLElement; edge: "top" | "bottom" }[] = [];
  let at: Node | undefined = paragraph.run ? (side === "after" ? paragraph.run.at(-1) : paragraph.run[0]) : paragraph.el;
  if (!at) return out;
  if (at === paragraph.el) out.push({ el: paragraph.el, edge: near });
  while (!beside(at, side === "after")) {
    const up: HTMLElement | null = at.parentElement;
    if (!up || up === box || /^T[DHR]$/.test(up.tagName)) return out;
    if (isBlock(up)) out.push({ el: up, edge: near });
    at = up;
  }
  for (let next = beside(at, side === "after"); isBlock(next) && !/^(?:TABLE|HR|TR|TD|TH)$/.test(next.tagName);) {
    out.push({ el: next, edge: far });
    const inside: HTMLElement = next;
    next = (side === "after" ? [...inside.childNodes] : [...inside.childNodes].reverse()).find((n) => n.nodeType !== Node.TEXT_NODE || n.textContent?.trim()) ?? null;
  }
  return out;
}

/** Whether there is a space before or after a paragraph the caret or selection is in (then the menu takes it away). */
export function hasSpace(box: HTMLElement, selection: Range | null, side: Side): boolean {
  return paragraphsAt(box, selection).some((p) => atGap(p, box, side).some(({ el, edge }) => hasMargin(el, edge)));
}

/** The paragraph as an element Outlook on Windows gives space to: a line or a cell's words become a <p> with none, as they were. */
function asParagraph({ el, run }: Paragraph): HTMLElement {
  if (!run && !/^(?:DIV|TD|TH|CENTER|CAPTION|DT|DD)$/.test(el.tagName)) return el;
  let p: HTMLElement;
  if (run) p = wrap(run, "p");
  else if (el.tagName !== "DIV" || Object.keys(el.dataset).length > 0) { // a cell, or a signature: its words in one
    if (el.childNodes.length === 0) el.append(document.createElement("br"));
    p = wrap([...el.childNodes], "p");
  } else {
    p = document.createElement("p");
    for (const { name, value } of [...el.attributes]) p.setAttribute(name, value);
    p.append(...el.childNodes);
    el.replaceWith(p);
  }
  for (const edge of ["margin-top", "margin-bottom"]) if (!p.style.getPropertyValue(edge)) p.style.setProperty(edge, "0");
  return p;
}

/** Adds or takes away the space before or after the caret's paragraph, or all selected; gives the selection back. */
export function setSpace(box: HTMLElement, selection: Range | null, side: Side, on: boolean): Range | null {
  const restore = selection && keepSelection(selection);
  const paragraphs = paragraphsAt(box, selection);
  // The first of several is worked out before any changes: each is an element, or words, of its own.
  for (const paragraph of paragraphs) {
    if (on) asParagraph(paragraph).style.setProperty(side === "after" ? "margin-bottom" : "margin-top", PARAGRAPH_SPACE);
    else for (const { el, edge } of atGap(paragraph, box, side)) if (hasMargin(el, edge)) el.style.setProperty(`margin-${edge}`, "0");
  }
  return restore?.() ?? null;
}

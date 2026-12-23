// What Bullets, Numbered list, Indent and Outdent do to a paragraph's own look
// (1.262.0). The browser puts a list inside the paragraph it was made from,
// <p style="line-height: 2.4"><ul>…</ul></p>, and whoever reads that closes the
// paragraph before the list, so the list was sent single spaced; and it drops
// a list item's look when the item is made a line again (Bullets pressed again,
// or Enter in an empty item). Here the look goes with the line both ways,
// words in it yet or not: to the list item, and back to a paragraph.
import { heightOf } from "./lineSpacing";
import { beside, BLOCKS, extent, holdsBlock, isBlock, keepSelection, paragraphsAt, wrap } from "./paragraphs";
import { restoreRange, saveRange } from "./richText";

export const LIST_COMMANDS: ReadonlySet<string> = new Set(["insertUnorderedList", "insertOrderedList", "indent", "outdent", "insertParagraph"]);

const isBreak = (node: Node | null | undefined): node is HTMLBRElement => node instanceof HTMLBRElement;

/** Puts the styles on el that it does not say itself. */
function put(el: HTMLElement, look: CSSStyleDeclaration) {
  for (const name of [...look]) if (!el.style.getPropertyValue(name)) el.style.setProperty(name, look.getPropertyValue(name));
}

/** How many letters text has. */
const letters = (text: string | null) => (text ?? "").replace(/[\s\u200b]/g, "").length;

/** Words, a picture or an empty line's <br> (or space), and which letters of the message it is. */
type Place = { node: ChildNode; from: number; to: number };

/**
 * All of those in the message, in order. No command changes how many letters come before one (a picture is one),
 * so a paragraph is found again by that: the browser puts the words in new nodes. An empty line, where most lists
 * are started, has no letter: its place is between the letters beside it, after the empty lines above it.
 */
function placesIn(box: HTMLElement): Place[] {
  const out: Place[] = [];
  let count = 0, empty = 0, written = false, blank: ChildNode | null = null;
  const add = (node: ChildNode, many: number) => { out.push({ node, from: count, to: count + many - 1 }); count += many; empty = 0; written = true; };
  const endLine = () => {
    if (blank && !written) { empty++; const at = count - 1 / (empty + 1); out.push({ node: blank, from: at, to: at }); }
    written = false;
    blank = null;
  };
  const read = (el: Node) => {
    for (const node of el.childNodes) {
      if (node instanceof Text) { const many = letters(node.data); if (many > 0) add(node, many); else if (node.data.includes("\u00a0")) blank ??= node; }
      else if (node instanceof HTMLImageElement) add(node, 1);
      else if (isBreak(node)) { blank ??= node; endLine(); }
      else if (isBlock(node)) { endLine(); read(node); endLine(); }
      else read(node);
    }
  };
  read(box);
  endLine();
  return out;
}

/** Makes the line the words are in a paragraph with the look its list item had, the lines beside it as they were. */
function paragraphAgain(words: ChildNode, holder: HTMLElement, look: CSSStyleDeclaration, box: HTMLElement) {
  let at = words;
  while (at.parentElement && at.parentElement !== holder) at = at.parentElement;
  const line = [at];
  for (let n = at.previousSibling; n && !holdsBlock(n) && !isBreak(n); n = n.previousSibling) line.unshift(n);
  for (let n = at.nextSibling; n && !holdsBlock(n) && !isBreak(line.at(-1)); n = n.nextSibling) line.push(n);
  const last = line.at(-1) ?? at, alone = holder !== box && holder.childNodes.length === line.length;
  if (alone && holder instanceof HTMLParagraphElement) { put(holder, look); return; }
  const spaced = look.marginTop !== "" || look.marginBottom !== "";
  const beforeOrAfter = [beside(line[0] ?? at, false), beside(last, true)];
  const el = wrap(line, spaced || holder instanceof HTMLParagraphElement || beforeOrAfter.some((n) => n instanceof HTMLParagraphElement) ? "p" : "div");
  if (last !== at && isBreak(last)) last.remove(); // the element ends the line now
  if (alone && holder.tagName === "DIV" && holder.attributes.length === 0) holder.replaceWith(el); // the line's own already
  put(el, look);
  // A list item has no room of its own on a side it does not say.
  if (spaced) for (const side of ["margin-top", "margin-bottom"]) if (!el.style.getPropertyValue(side)) el.style.setProperty(side, "0");
  if (holder instanceof HTMLParagraphElement) { put(el, holder.style); freeBlocks(holder); }
}

/** Takes the lists and paragraphs out of a paragraph, its other words left in paragraphs like it. */
function freeBlocks(paragraph: HTMLParagraphElement) {
  const marks = [...paragraph.attributes].filter(({ name }) => name.startsWith("data-"));
  const looks = [...paragraph.attributes].filter((a) => !marks.includes(a));
  let run: ChildNode[] = [];
  const end = () => {
    if (run.some((n) => n.nodeType === Node.ELEMENT_NODE || letters(n.textContent) > 0)) {
      const own = wrap(run, "p"), last = own.lastChild;
      for (const { name, value } of looks) own.setAttribute(name, value);
      if (isBreak(last) && last.previousSibling && !isBreak(last.previousSibling)) last.remove(); // it ended a line of words, and is not an empty one
    }
    run = [];
  };
  for (const kid of [...paragraph.childNodes]) if (holdsBlock(kid)) end(); else run.push(kid);
  end();
  if (marks.length === 0) { paragraph.replaceWith(...paragraph.childNodes); return; }
  const holder = document.createElement("div"); // a candidate's block stays marked as theirs
  for (const { name, value } of marks) holder.setAttribute(name, value);
  holder.append(...paragraph.childNodes);
  paragraph.replaceWith(holder);
}

/** Whether Enter leaves the list here: the caret is in an item with nothing in it yet. */
export function leavesList(box: HTMLElement): boolean {
  const caret = saveRange(box), at = caret?.startContainer, item = (at instanceof Element ? at : at?.parentElement)?.closest("li");
  return Boolean(caret?.collapsed && item && box.contains(item) && letters(item.textContent) === 0 && !item.querySelector("img, table"));
}

/** Runs one of those commands on the selection in the message, each paragraph keeping its look. */
export function keepLook(box: HTMLElement, command: () => void) {
  const places = placesIn(box);
  const before = paragraphsAt(box, saveRange(box)).flatMap((paragraph) => {
    const { el, run } = paragraph, range = extent(paragraph), look = document.createElement("span").style;
    const own = places.filter(({ node }) => range.isPointInRange(node, 0)), first = own[0], last = own.at(-1);
    if (!run) look.cssText = el.style.cssText;
    return first && last ? [{ el, look, height: heightOf(el, box), from: first.from, to: last.to }] : [];
  });
  command();
  const now = saveRange(box), selection = now && keepSelection(now);
  for (const { node, from } of placesIn(box)) {
    const was = before.find((p) => p.from <= from && from <= p.to), block = node.parentElement?.closest<HTMLElement>(BLOCKS);
    if (!was || !block) continue;
    const holder = box.contains(block) ? block : box, item = holder === box ? null : holder.closest("li");
    if (item && item !== was.el) {
      // Still in what gave it its look (a line's <div>, a cell): its spacing alone, which Outlook on Windows draws on the item.
      if (!/^(?:P|LI)$/.test(was.el.tagName) && was.el.contains(item)) { if (was.height !== "normal" && !item.style.lineHeight) item.style.lineHeight = was.height; }
      else put(item, was.look);
    } else if (!item && was.el.tagName === "LI" && [...was.look].some((name) => holder.style.getPropertyValue(name) !== was.look.getPropertyValue(name))) {
      paragraphAgain(node, holder, was.look, box);
    }
  }
  box.querySelectorAll<HTMLParagraphElement>("p[style]").forEach((p) => { if (p.querySelector("ul, ol, p")) freeBlocks(p); });
  if (selection) restoreRange(box, selection());
}

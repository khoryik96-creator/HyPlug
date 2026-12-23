// What Bullets, Numbered list, Indent and Outdent do to a paragraph's own look
// (1.262.0). The browser puts a list inside the paragraph it was made from,
// <p style="line-height: 2.4"><ul>…</ul></p>, and whoever reads that closes the
// paragraph before the list, so the list was sent single spaced; and it drops
// a list item's look when the item is made a line again. Here the look goes
// with the words both ways: to the list item, and back to a paragraph.
import { heightOf } from "./lineSpacing";
import { beside, BLOCKS, extent, holdsBlock, keepSelection, paragraphsAt, wrap } from "./paragraphs";
import { restoreRange, saveRange } from "./richText";

export const LIST_COMMANDS: ReadonlySet<string> = new Set(["insertUnorderedList", "insertOrderedList", "indent", "outdent"]);

const isBreak = (node: Node | null | undefined): node is HTMLBRElement => node instanceof HTMLBRElement;

/** Puts the styles on el that it does not say itself. */
function put(el: HTMLElement, look: CSSStyleDeclaration) {
  for (const name of [...look]) if (!el.style.getPropertyValue(name)) el.style.setProperty(name, look.getPropertyValue(name));
}

/** How many letters text has. No command changes that, so a paragraph is found again by those before it (the browser puts the words in new nodes). */
const letters = (text: string | null) => (text ?? "").replace(/[\s\u200b]/g, "").length;

/** Makes the line the words are in, one no element holds alone, a paragraph with the look its list item had. */
function paragraphAgain(words: Text, holder: HTMLElement, look: CSSStyleDeclaration) {
  let at: ChildNode = words;
  while (at.parentElement && at.parentElement !== holder) at = at.parentElement;
  const line = [at];
  for (let n = at.previousSibling; n && !holdsBlock(n) && !isBreak(n); n = n.previousSibling) line.unshift(n);
  for (let n = at.nextSibling; n && !holdsBlock(n) && !isBreak(line.at(-1)); n = n.nextSibling) line.push(n);
  const last = line.at(-1) ?? at;
  const spaced = look.marginTop !== "" || look.marginBottom !== "";
  const beforeOrAfter = [beside(line[0] ?? at, false), beside(last, true)];
  const el = wrap(line, spaced || beforeOrAfter.some((n) => n instanceof HTMLParagraphElement) ? "p" : "div");
  if (line.length > 1 && isBreak(last)) last.remove(); // the element ends the line now
  put(el, look);
  // A list item has no room of its own on a side it does not say.
  if (spaced) for (const side of ["margin-top", "margin-bottom"]) if (!el.style.getPropertyValue(side)) el.style.setProperty(side, "0");
}

/** Takes the lists out of a paragraph, its other words left in paragraphs like it. */
function freeLists(paragraph: HTMLParagraphElement) {
  const marks = [...paragraph.attributes].filter(({ name }) => name.startsWith("data-"));
  const looks = [...paragraph.attributes].filter((a) => !marks.includes(a));
  let run: ChildNode[] = [];
  const end = () => {
    if (run.some((n) => n.nodeType === Node.ELEMENT_NODE || letters(n.textContent) > 0)) {
      const own = wrap(run, "p"), last = own.lastChild;
      for (const { name, value } of looks) own.setAttribute(name, value);
      if (isBreak(last) && own.childNodes.length > 1) last.remove();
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

/** Runs one of those commands on the selection in the message, each paragraph keeping its look. */
export function keepLook(box: HTMLElement, command: () => void) {
  const upTo = document.createRange();
  upTo.setStart(box, 0);
  const before = paragraphsAt(box, saveRange(box)).map((paragraph) => {
    const { el, run } = paragraph, range = extent(paragraph), look = document.createElement("span").style;
    upTo.setEnd(range.startContainer, range.startOffset);
    const from = letters(upTo.toString());
    if (!run) look.cssText = el.style.cssText;
    return { el, look, height: heightOf(el, box), from, to: from + letters(range.toString()) };
  });
  command();
  const now = saveRange(box), selection = now && keepSelection(now);
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), texts: Text[] = [];
  while (walk.nextNode()) texts.push(walk.currentNode as Text);
  let at = 0;
  for (const words of texts) {
    const from = at;
    at += letters(words.data);
    const was = at > from ? before.find((p) => p.from <= from && from < p.to) : undefined;
    const block = words.parentElement?.closest<HTMLElement>(BLOCKS);
    if (!was || !block) continue;
    const holder = box.contains(block) ? block : box, item = holder === box ? null : holder.closest("li");
    if (item && item !== was.el) {
      // Still in what gave it its look (a line's <div>, a cell): its spacing alone, which Outlook on Windows draws on the item.
      if (!/^(?:P|LI)$/.test(was.el.tagName) && was.el.contains(item)) { if (was.height !== "normal" && !item.style.lineHeight) item.style.lineHeight = was.height; }
      else put(item, was.look);
    } else if (!item && was.el.tagName === "LI" && [...was.look].some((name) => holder.style.getPropertyValue(name) !== was.look.getPropertyValue(name))) {
      if (holder instanceof HTMLParagraphElement) put(holder, was.look); else paragraphAgain(words, holder, was.look);
    }
  }
  box.querySelectorAll<HTMLParagraphElement>("p[style]").forEach((p) => { if (p.querySelector("ul, ol")) freeLists(p); });
  if (selection) restoreRange(box, selection());
}

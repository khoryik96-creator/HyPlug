// The paragraphs of the message the caret or a selection is in, for the line
// spacing menu (1.262.0). A message is typed, pasted or taken from a template,
// so a paragraph may be a <p> or <div>, a list item's own line, a table cell's
// writing, or words with no element of their own (typed straight into the box,
// or beside a table in a cell): all of them count.

export const BLOCKS = "p,div,ul,ol,li,h1,h2,h3,h4,h5,h6,blockquote,pre,center,table,thead,tbody,tfoot,tr,td,th,caption,colgroup,col,hr,dl,dt,dd";
const HOLDS_WORDS = /^(?:P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|CENTER|TD|TH|CAPTION|DT|DD)$/;

export const isBlock = (node: Node | null | undefined): node is HTMLElement => node instanceof HTMLElement && node.matches(BLOCKS);
/** A block, or something inline around one (a <font> around paragraphs). */
const holdsBlock = (node: Node) => isBlock(node) || (node instanceof HTMLElement && node.querySelector(BLOCKS) !== null);

/** A paragraph: the element that is one, or the words (run) in `el` that have no element of their own. */
export type Paragraph = { el: HTMLElement; run: ChildNode[] | null };

/** The paragraphs in el, in reading order. */
function paragraphsIn(el: HTMLElement, box: HTMLElement): Paragraph[] {
  const kids = [...el.childNodes];
  if (el !== box && !kids.some(holdsBlock)) return HOLDS_WORDS.test(el.tagName) ? [{ el, run: null }] : [];
  const out: Paragraph[] = [];
  let run: ChildNode[] = [];
  let own = el.tagName !== "LI"; // an item's own line, above a list inside it, is the item itself
  const end = () => {
    if (run.some((n) => n.nodeType === Node.ELEMENT_NODE || (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))) {
      out.push({ el, run: own ? run : null });
      own = true;
    }
    run = [];
  };
  for (const kid of kids) {
    if (!holdsBlock(kid)) { run.push(kid); continue; }
    end();
    out.push(...paragraphsIn(kid as HTMLElement, box));
  }
  end();
  return out;
}

/** What a paragraph covers: an item's own line ends where the list inside it starts. */
export function extent({ el, run }: Paragraph): Range {
  const range = document.createRange();
  range.selectNodeContents(el);
  const first = run?.[0], last = run?.at(-1);
  if (first && last) { range.setStartBefore(first); range.setEndAfter(last); }
  else {
    const inner = [...el.childNodes].find(holdsBlock);
    if (inner) range.setEndBefore(inner);
  }
  return range;
}

/**
 * Whether the selection takes in any of the paragraph: one that only ends at its very start (a triple click on
 * the line above) does not, but for the message's empty last line, where Ctrl+A ends.
 */
function touches(paragraph: Paragraph, selection: Range, last: boolean): boolean {
  const range = extent(paragraph);
  if (last && range.toString() === "" && range.isPointInRange(selection.endContainer, selection.endOffset)) return true;
  if (range.compareBoundaryPoints(Range.END_TO_START, selection) >= 0 || range.compareBoundaryPoints(Range.START_TO_END, selection) <= 0) return false;
  if (range.compareBoundaryPoints(Range.END_TO_END, selection) <= 0) return true;
  range.setEnd(selection.endContainer, selection.endOffset);
  return range.toString() !== "" || range.cloneContents().querySelector("br, img") !== null;
}

/** The paragraph the caret is in, or all the selection touches; with no caret in the message yet, all of it. */
export function paragraphsAt(box: HTMLElement, selection: Range | null): Paragraph[] {
  const all = paragraphsIn(box, box);
  if (!selection || !box.contains(selection.commonAncestorContainer)) return all;
  if (!selection.collapsed) {
    const touched = all.filter((p) => touches(p, selection, p === all.at(-1)));
    if (touched.length > 0) return touched;
  }
  const { startContainer: node, startOffset: offset } = selection;
  const at = all.find((p) => extent(p).isPointInRange(node, offset));
  if (at) return [at];
  // Between paragraphs: the one that starts there, else the last before it.
  const next = all.find((p) => extent(p).comparePoint(node, offset) < 0) ?? all.at(-1);
  return next ? [next] : [];
}

/** The paragraph's words in an element of their own, put where they were. */
export function wrap(run: ChildNode[], tag: "div" | "p"): HTMLElement {
  const el = document.createElement(tag);
  run[0]?.before(el);
  el.append(...run);
  return el;
}

/** Where the selection is, to put back after the paragraphs' elements changed around the same words. */
export function keepSelection(range: Range): () => Range {
  const point = (node: Node, offset: number) => {
    if (node.nodeType === Node.TEXT_NODE) return () => [node, offset] as const;
    const at = node.childNodes[offset], before = node.childNodes[offset - 1];
    const beside = (n: Node, by: number) => [n.parentNode ?? node, [...(n.parentNode?.childNodes ?? [])].indexOf(n as ChildNode) + by] as const;
    return () => (at?.parentNode ? beside(at, 0) : before?.parentNode ? beside(before, 1) : [node, 0] as const);
  };
  const start = point(range.startContainer, range.startOffset), end = point(range.endContainer, range.endOffset);
  return () => {
    const kept = document.createRange();
    kept.setStart(...start());
    kept.setEnd(...end());
    return kept;
  };
}

/** An empty line, its caret place a <br>. */
export function emptyLine(tag: "div" | "p" = "div"): HTMLElement {
  const line = document.createElement(tag);
  line.append(document.createElement("br"));
  return line;
}

/** What stands just after (or before) node, white space between blocks left out. */
export function beside(node: Node, after: boolean): Node | null {
  const step = (n: Node) => (after ? n.nextSibling : n.previousSibling);
  let next = step(node);
  while (next && (next.nodeType === Node.COMMENT_NODE || (next.nodeType === Node.TEXT_NODE && !next.textContent?.trim()))) next = step(next);
  return next;
}

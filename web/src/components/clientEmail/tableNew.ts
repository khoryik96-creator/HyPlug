// A new table put in the message, with as many rows and columns as asked for
// (1.262.0): as wide as the message, its columns even, and drawn as the
// candidates' tables HyPlug makes. Every line, width and padding is on the
// cells, and the widths are in the attribute too, because Outlook on Windows
// goes by those.
import { ownPartEnd } from "./editorPlaces";
import { beside, emptyLine, extent, type Paragraph, paragraphsAt } from "./paragraphs";
import { caretInto } from "./tableRows";

export const CELL_LOOK = "border:1px solid #c8c8d0;padding:6px 8px;text-align:left;vertical-align:top";
/** The shading as background-color: the server keeps that (emails/html.go), and the shorthand only as a colour. */
export const HEADING_LOOK = `${CELL_LOOK};background-color:#f0edf9`;

export const MOST_ROWS = 50;
export const MOST_COLUMNS = 12;
/** rows counts the heading row in; a table of one row has none. */
export type TableSize = { rows: number; columns: number; heading: boolean };

/** The font and size the words at `node` are given (Outlook on Windows does not hand a message's down into its tables). */
function fontAt(box: HTMLElement, node: Node | null): string {
  let family = "", size = "";
  for (let el = node instanceof Element ? node : node?.parentElement ?? null; el && el !== box && box.contains(el); el = el.parentElement) {
    if (!(el instanceof HTMLElement)) continue;
    family ||= el.style.fontFamily || (el.tagName === "FONT" ? el.getAttribute("face") ?? "" : "");
    size ||= el.style.fontSize;
  }
  // "Segoe UI" is a name without its quotes too; nothing else ends a style.
  family = family.replace(/["';<>&]/g, "");
  return `${family ? `;font-family:${family}` : ""}${/^[\w.%]+$/.test(size) ? `;font-size:${size}` : ""}`;
}

function newTable({ rows, columns, heading }: TableSize, font: string): HTMLTableElement {
  const part = Math.round(10000 / columns) / 100;
  const width = `width="${String(Math.round(part))}%" style="width:${String(part)}%;`;
  const row = (tag: "th" | "td", look: string) => `<tr>${`<${tag} ${width}${look}${font}"><br></${tag}>`.repeat(columns)}</tr>`;
  const headed = heading && rows > 1;
  const holder = document.createElement("div");
  holder.innerHTML = `<table width="100%" style="width:100%;border-collapse:collapse">${headed ? `<thead>${row("th", HEADING_LOOK)}</thead>` : ""}`
    + `<tbody>${row("td", CELL_LOOK).repeat(headed ? rows - 1 : rows)}</tbody></table>`;
  return holder.firstElementChild as HTMLTableElement;
}

const empty = (el: HTMLElement) => !el.textContent.replace(/\u200b/g, "").trim() && !el.querySelector("img, hr, table");

/** The caret, or the paragraph's start when the caret is only beside it. */
function startIn(paragraph: Paragraph, caret: Range): Range {
  const words = extent(paragraph);
  if (words.isPointInRange(caret.startContainer, caret.startOffset)) return caret;
  words.collapse(true);
  return words;
}

/** Parts the paragraph at the caret, what follows it on a line of its own (an empty one, at its end), and puts table between. */
function putBetween(table: HTMLTableElement, { el, run }: Paragraph, caret: Range) {
  const after = caret.cloneRange();
  const last = run?.at(-1);
  if (last) after.setEndAfter(last); else after.setEnd(el, el.childNodes.length);
  const marked = Object.keys(el.dataset).length > 0;
  const words = after.extractContents();
  if (run || (marked && el.tagName !== "P")) { // words with no element of their own, or a signature: inside what holds them
    const rest = document.createElement("div");
    rest.append(words);
    if (empty(rest)) rest.replaceChildren(document.createElement("br"));
    after.insertNode(rest);
    after.insertNode(table);
    return;
  }
  const rest = el.cloneNode(false) as HTMLElement;
  for (const name of rest.getAttributeNames()) if (name.startsWith("data-")) rest.removeAttribute(name); // a candidate's block is marked once
  rest.append(words);
  if (empty(rest)) rest.replaceChildren(document.createElement("br"));
  el.after(table, rest);
  if (empty(el)) el.remove();
}

/** A table, or something that ends (or starts) with one. */
const isTable = (node: Node | null, last: boolean): boolean => node instanceof HTMLElement
  && (node.tagName === "TABLE" || isTable(last ? node.lastElementChild : node.firstElementChild, last));

/**
 * Puts a new table where the caret is and gives the caret, in its first cell.
 * Below the table, list or candidates the caret is in; with no caret yet, above the
 * signature and the message quoted below. There is a line to write on under
 * it, and between it and another table (Outlook on Windows would join them),
 * and above it when it would be the first thing in the message.
 */
export function insertTable(box: HTMLElement, selection: Range | null, size: TableSize): Range {
  const caret = selection && box.contains(selection.endContainer) ? selection.cloneRange() : null;
  caret?.collapse(false); // nothing selected is written over
  const table = newTable(size, fontAt(box, caret?.endContainer ?? null));
  let around: Element | null = null;
  for (let at = caret?.endContainer ?? null; at && at !== box; at = at.parentNode) if (at instanceof Element && at.matches("table, ul, ol, [data-candidate-summary]")) around = at;
  const paragraph = caret && !around ? paragraphsAt(box, caret)[0] : undefined;
  const below = caret ? undefined : ownPartEnd(box);
  if (around) around.after(table);
  else if (caret && paragraph) putBetween(table, paragraph, startIn(paragraph, caret));
  else if (below) below.before(table);
  else box.append(table);
  const above = beside(table, false), under = beside(table, true);
  if (!above || isTable(above, true)) table.before(emptyLine());
  if (!under || isTable(under, false) || (around && !(under instanceof HTMLElement && empty(under)))) table.after(emptyLine());
  const first = table.rows[0]?.cells[0];
  return caretInto(first as HTMLTableCellElement);
}

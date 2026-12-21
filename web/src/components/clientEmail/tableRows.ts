// Adding a row to a table in the message, as in Word and Outlook (1.244.0):
// Row below on the toolbar while the caret is in a cell, or Tab in a table's
// last cell. The new row is empty, its cells shaped like the ones above them
// (lines, padding, alignment, the widths a column was resized to), so it
// looks the same here and in the email. Browsers have no command for tables
// in editable text, so the row is built here. Tab elsewhere in a table moves
// to the next cell, Shift+Tab to the one before.

// What a new cell takes from the one above it: its look and its width, never
// what marks its content (a field, a candidate, a detail not on record).
const KEPT = ["style", "width", "align", "valign", "colspan", "bgcolor"];

/** The table cell holding the caret, if the caret is in one in the message. */
export function cellAt(box: HTMLElement | null, range: Range | null): HTMLTableCellElement | null {
  const node = range?.startContainer ?? null;
  if (!box || !node || !box.contains(node)) return null;
  const cell = (node instanceof Element ? node : node.parentElement)?.closest("td, th");
  return cell instanceof HTMLTableCellElement && box.contains(cell) ? cell : null;
}

/** A new, empty row just below cell's row, a cell for each of its cells; gives the new row's first cell. */
export function addRowBelow(cell: HTMLTableCellElement): HTMLTableCellElement | null {
  const row = cell.parentElement;
  if (!(row instanceof HTMLTableRowElement)) return null;
  const header = [...row.cells].every((c) => c.tagName === "TH");
  const added = document.createElement("tr");
  for (const attr of ["style", "align", "valign"]) {
    const value = row.getAttribute(attr);
    if (value !== null && !(header && attr === "style")) added.setAttribute(attr, value);
  }
  for (const above of row.cells) added.appendChild(emptyCell(above));
  // A header row in the table's head: the row goes at the top of its body (one made if it has none).
  const section = row.parentElement;
  const table = row.closest("table");
  if (header && section instanceof HTMLTableSectionElement && section.tagName === "THEAD" && table) {
    let body = table.tBodies[0];
    if (!body) { body = document.createElement("tbody"); section.after(body); }
    body.prepend(added);
  } else lastSpanned(row).after(added);
  return added.cells[0] ?? null;
}

/** The last row row's cells reach down to (a cell across rows, as a pasted table can have): the new row goes after it. */
function lastSpanned(row: HTMLTableRowElement): HTMLTableRowElement {
  const span = Math.max(1, ...[...row.cells].map((c) => c.rowSpan));
  let last = row;
  for (let i = 1; i < span && last.nextElementSibling instanceof HTMLTableRowElement; i++) last = last.nextElementSibling;
  return last;
}

/** An empty body cell shaped like above: a <br> to put the caret in. A header's shading stays in the header. */
function emptyCell(above: HTMLTableCellElement): HTMLTableCellElement {
  const cell = document.createElement("td");
  for (const attr of KEPT) {
    const value = above.getAttribute(attr);
    if (value === null || (above.tagName === "TH" && attr === "bgcolor")) continue;
    cell.setAttribute(attr, value);
  }
  if (above.tagName === "TH") {
    cell.style.removeProperty("background-color");
    cell.style.removeProperty("background");
    cell.style.removeProperty("font-weight");
    if (cell.getAttribute("style") === "") cell.removeAttribute("style");
  }
  cell.appendChild(document.createElement("br"));
  return cell;
}

/** The cells of cell's own table (not of one inside it), in reading order. */
function cellsOf(cell: HTMLTableCellElement): HTMLTableCellElement[] {
  const table = cell.closest("table");
  if (!table) return [cell];
  return [...table.rows].flatMap((r) => [...r.cells]);
}

/** The cell Tab (or Shift+Tab, back) moves to; null after the table's last cell. */
export function nextCell(cell: HTMLTableCellElement, back: boolean): HTMLTableCellElement | null {
  const cells = cellsOf(cell);
  const at = cells.indexOf(cell);
  return cells[back ? at - 1 : at + 1] ?? null;
}

/** The caret at the end of cell's writing (in an empty cell, before its <br>). */
export function caretInto(cell: HTMLTableCellElement): Range {
  const range = document.createRange();
  const last = cell.lastChild;
  if (last instanceof HTMLBRElement) range.setStartBefore(last);
  else { range.selectNodeContents(cell); range.collapse(false); }
  range.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  return range;
}

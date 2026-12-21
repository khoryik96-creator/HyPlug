// Rows of a table in the message, as in Word and Outlook (1.244.0): Row
// above, Row below and Delete row on the toolbar while the caret is in a
// cell, or Tab in a table's last cell for a row below. A new row is empty,
// its cells shaped like the ones of the caret's row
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

/** Whether row is a header row: its cells are all headings (th). */
export const isHeaderRow = (row: HTMLTableRowElement) => [...row.cells].every((c) => c.tagName === "TH");

/** Where the caret is for the table tools: a header row (no row above it, not deleted there), a body row, or no table. */
export function tableSpot(box: HTMLElement | null, range: Range | null): "header" | "body" | null {
  const row = cellAt(box, range)?.parentElement;
  return row instanceof HTMLTableRowElement ? (isHeaderRow(row) ? "header" : "body") : null;
}

/**
 * A new, empty row just below (or above) cell's row, a cell for each of its
 * cells; gives the new row's first cell. Above a header row it is not put:
 * the table's headings stay its first row.
 */
export function addRow(cell: HTMLTableCellElement, where: "above" | "below" = "below"): HTMLTableCellElement | null {
  const row = cell.parentElement;
  if (!(row instanceof HTMLTableRowElement)) return null;
  const header = isHeaderRow(row);
  if (header && where === "above") return null;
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
  } else if (where === "above") row.before(added);
  else lastSpanned(row).after(added);
  return added.cells[0] ?? null;
}

/**
 * Takes cell's row out of its table and gives where the caret goes: the same
 * column of the row below, else of the one above. A header row stays. The
 * table's last row with writing under its headings takes the whole table with
 * it (a table of headings alone says nothing): the caret goes where it was.
 */
export function deleteRow(cell: HTMLTableCellElement): Range | null {
  const row = cell.parentElement;
  const table = row?.closest("table");
  if (!(row instanceof HTMLTableRowElement) || !table || isHeaderRow(row)) return null;
  const rows = [...table.rows];
  if (rows.filter((r) => !isHeaderRow(r)).length <= 1) {
    const range = document.createRange();
    range.setStartBefore(table);
    table.remove();
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    return range;
  }
  const at = rows.indexOf(row);
  keepSpans(rows, at);
  const to = rows[at + 1] ?? rows[at - 1];
  const column = cell.cellIndex;
  row.remove();
  const target = to?.cells[Math.min(column, to.cells.length - 1)];
  return target ? caretInto(target) : null;
}

/** Cells across rows keep their place when the row at `at` goes: one from above spans a row less, one from it moves down. */
function keepSpans(rows: HTMLTableRowElement[], at: number) {
  rows.slice(0, at).forEach((r, i) => {
    for (const c of r.cells) if (c.rowSpan > 1 && i + c.rowSpan > at) c.rowSpan -= 1;
  });
  const row = rows[at], below = rows[at + 1];
  if (!row || !below) return;
  // In column order, each where it stood in its row: the row below has no cell there.
  for (const [c, i] of [...row.cells].map((x, i) => [x, i] as const).filter(([x]) => x.rowSpan > 1)) {
    c.rowSpan -= 1;
    below.insertBefore(c, below.cells[i] ?? null);
  }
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

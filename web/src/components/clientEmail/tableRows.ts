// Rows of a table in the message, as in Word and Outlook (1.246.0): Row
// above, Row below and Delete row on the toolbar while the caret is in a
// cell, or Tab in a table's last cell for a row below. A new row is empty,
// its cells shaped like the ones of the caret's row
// (lines, padding, alignment, the widths a column was resized to), so it
// looks the same here and in the email. Browsers have no command for tables
// in editable text, so the row is built here. Tab elsewhere in a table moves
// to the next cell, Shift+Tab to the one before.

import { cellNear, crossing, type Grid, gridOf, groupOf, settleSpans } from "./tableGrid";

// What a new cell takes from the one above it: its look and its width, never
// what marks its content (a field, a candidate, a detail not on record).
export const KEPT = ["style", "width", "align", "valign", "bgcolor"];

/** The table cell holding the caret, if the caret is in one in the message. */
export function cellAt(box: HTMLElement | null, range: Range | null): HTMLTableCellElement | null {
  const node = range?.startContainer ?? null;
  if (!box || !node || !box.contains(node)) return null;
  const cell = (node instanceof Element ? node : node.parentElement)?.closest("td, th");
  return cell instanceof HTMLTableCellElement && box.contains(cell) ? cell : null;
}

/** Whether row is a header row: its cells are all headings (th). */
export const isHeaderRow = (row: HTMLTableRowElement) => [...row.cells].every((c) => c.tagName === "TH");

export type TableSpot = "header" | "body" | "outside" | null;

/**
 * Where the caret is for the table tools: a header row (no row above it, not deleted there), a body row, outside
 * the message's tables (room is kept for the tools), or null in a message with none.
 */
export function tableSpot(box: HTMLElement | null, range: Range | null): TableSpot {
  const row = cellAt(box, range)?.parentElement;
  if (row instanceof HTMLTableRowElement) return isHeaderRow(row) ? "header" : "body";
  return box?.querySelector("table") ? "outside" : null;
}

/**
 * A new, empty row just below (or above) cell's row, a cell for each column
 * it leaves open; gives the new row's first cell. A cell across rows that the
 * new row cuts through grows by a row; a caret's cell across rows has the new
 * row below (or above) all of it. Above a header row it is not put: the
 * table's headings stay its first row.
 */
export function addRow(cell: HTMLTableCellElement, where: "above" | "below" = "below"): HTMLTableCellElement | null {
  const row = cell.parentElement;
  const table = row?.closest("table");
  if (!(row instanceof HTMLTableRowElement) || !table) return null;
  const header = isHeaderRow(row);
  if (header && where === "above") return null;
  const group = groupOf(row, table);
  const grid = gridOf(group);
  const place = grid.place.get(cell);
  if (!place) return null;
  settleSpans(grid);
  const added = document.createElement("tr");
  for (const attr of ["style", "align", "valign"]) {
    const value = row.getAttribute(attr);
    if (value !== null && !(header && attr === "style")) added.setAttribute(attr, value);
  }
  // A header row in the table's head: the row goes at the top of its body (one made if it has none).
  if (header && group instanceof HTMLTableSectionElement && group.tagName === "THEAD") {
    fill(added, grid, place.row, new Set());
    let body = table.tBodies[0];
    if (!body) { body = document.createElement("tbody"); group.after(body); }
    body.prepend(added);
    return added.cells[0] ?? null;
  }
  const line = where === "above" ? place.row : place.row + place.rows; // the new row goes just above grid row `line`
  const grown = crossing(grid, line);
  const covered = new Set(grown.flatMap((c) => { const p = grid.place.get(c); return p ? Array.from({ length: p.cols }, (_, i) => p.col + i) : []; }));
  for (const c of grown) c.rowSpan = (grid.place.get(c)?.rows ?? 1) + 1;
  fill(added, grid, where === "above" ? place.row : line - 1, covered);
  const next = grid.rows[line];
  if (next) next.before(added); else grid.rows[line - 1]?.after(added);
  return added.cells[0] ?? null;
}

/** The new row's cells: one for each column not covered, shaped like the cell at that column of the row beside it. */
function fill(added: HTMLTableRowElement, grid: Grid, beside: number, covered: Set<number>) {
  for (let col = 0; col < grid.width;) {
    if (covered.has(col)) { col++; continue; }
    const like = cellNear(grid, beside, col);
    const place = like && grid.place.get(like);
    // A cell across columns starting here: the new one too, as far as the columns are open.
    let cols = 1;
    if (place?.col === col) while (cols < place.cols && col + cols < grid.width && !covered.has(col + cols)) cols++;
    added.appendChild(emptyCell(like, cols));
    col += cols;
  }
}

/** Takes the whole table out and gives the caret where it was. */
export function removeTable(table: HTMLTableElement): Range {
  const range = document.createRange();
  range.setStartBefore(table);
  table.remove();
  range.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  return range;
}

/**
 * Takes cell's row out of its table and gives where the caret goes: the same
 * column of the row below, else of the one above. A header row stays. The
 * table's last row with writing under its headings takes the whole table with
 * it (a table of headings alone says nothing): the caret goes where it was.
 * A cell across rows from above loses a row; one starting in the row moves
 * down to its column in the row below.
 */
export function deleteRow(cell: HTMLTableCellElement): Range | null {
  const row = cell.parentElement;
  const table = row?.closest("table");
  if (!(row instanceof HTMLTableRowElement) || !table || isHeaderRow(row)) return null;
  const rows = [...table.rows];
  if (rows.filter((r) => !isHeaderRow(r)).length <= 1) return removeTable(table);
  const grid = gridOf(groupOf(row, table));
  settleSpans(grid);
  const at = grid.rows.indexOf(row);
  const column = grid.place.get(cell)?.col ?? 0;
  for (const c of crossing(grid, at)) c.rowSpan = (grid.place.get(c)?.rows ?? 2) - 1;
  const below = grid.rows[at + 1];
  const moving = [...row.cells].filter((c) => (grid.place.get(c)?.rows ?? 1) > 1);
  const colOf = (c: HTMLTableCellElement) => grid.place.get(c)?.col ?? 0;
  for (const c of moving.sort((x, y) => colOf(x) - colOf(y))) {
    c.rowSpan = (grid.place.get(c)?.rows ?? 2) - 1;
    below?.insertBefore(c, [...below.cells].find((n) => colOf(n) > colOf(c)) ?? null);
  }
  const to = rows[rows.indexOf(row) + 1] ?? rows[rows.indexOf(row) - 1];
  row.remove();
  // The same column, or the row's last cell when it is narrower (1.246.0); the caret always stays in the message.
  const after = to && gridOf(groupOf(to, table));
  const target = (after && cellNear(after, after.rows.indexOf(to), column)) ?? to?.cells[to.cells.length - 1];
  if (target) return caretInto(target);
  const range = document.createRange();
  range.setStartBefore(table);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  return range;
}

/** An empty body cell shaped like `above`, across `cols` columns: a <br> to put the caret in. A header's shading stays in the header. */
export function emptyCell(above: HTMLTableCellElement | undefined, cols: number): HTMLTableCellElement {
  const cell = document.createElement("td");
  if (cols > 1) cell.colSpan = cols;
  for (const attr of above ? KEPT : []) {
    const value = above?.getAttribute(attr) ?? null;
    if (value === null || (above?.tagName === "TH" && attr === "bgcolor")) continue;
    cell.setAttribute(attr, value);
  }
  if (above?.tagName === "TH") {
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

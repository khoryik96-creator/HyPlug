// Columns of a table in the message, as in Word and Outlook (1.260.0): one
// added left or right of the caret's, or taken out, in the headings and every
// row. A cell across columns grows or shrinks around it (tableGrid), and the
// table stays as wide as it was: a new column takes its room from the others,
// and in a table as wide as the message the others share what one leaves.
import { type Grid, gridsOf, settleSpans } from "./tableGrid";
import { caretInto, emptyCell, isHeaderRow, KEPT, removeTable } from "./tableRows";

/** A width as written: how many of which unit; on a cell's style, or its (or a <col>'s) width attribute. */
type Width = { size: number; unit: string };
const read = (value: string | null | undefined): Width | null => {
  const m = /^\s*([\d.]+)(px|pt|%|)\s*$/i.exec(value ?? "");
  return m && Number(m[1]) > 0 ? { size: Number(m[1]), unit: m[2]?.toLowerCase() ?? "" } : null;
};
type Sized = HTMLTableCellElement | HTMLTableColElement;
const said = (el: Sized | undefined): Width | null => (el ? read(el.style.width) ?? read(el.getAttribute("width")) : null);

/** Changes el's width where it says one, in the style and in the attribute Outlook on Windows goes by. */
function resize(el: Sized, change: (size: number, unit: string) => number) {
  const style = read(el.style.width), attribute = read(el.getAttribute("width"));
  if (style) {
    el.style.width = `${String(Math.max(0, Math.round(change(style.size, style.unit) * 100) / 100))}${style.unit}`;
    if (el.style.minWidth) el.style.minWidth = el.style.width; // a column that holds its width (tableResize.ts) holds the new one
  }
  if (attribute) el.setAttribute("width", `${String(Math.max(1, Math.round(change(attribute.size, attribute.unit))))}${attribute.unit === "%" ? "%" : ""}`);
}

/** The table's <col>s, one for each column (from Excel or Google Sheets); none when they do not say a column each. */
function colsOf(table: HTMLTableElement, width: number): HTMLTableColElement[] {
  const cols = [...table.querySelectorAll<HTMLTableColElement>(":scope > colgroup > col, :scope > col")];
  if (cols.length === 0) return [];
  for (const col of cols.filter((c) => c.span > 1)) {
    for (let n = col.span; n > 1; n--) col.after(col.cloneNode());
    for (let at: Element | null = col; at instanceof HTMLTableColElement && at.span > 1; at = at.nextElementSibling) at.removeAttribute("span");
  }
  const each = [...table.querySelectorAll<HTMLTableColElement>(":scope > colgroup > col, :scope > col")];
  return each.length === width ? each : [];
}

/** How wide each column says it is: a cell of that column alone, else its <col>. */
function widthsOf(grids: Grid[], cols: HTMLTableColElement[], width: number): (Width | null)[] {
  return Array.from({ length: width }, (_, c) => {
    for (const grid of grids) for (const line of grid.at) {
      const cell = line[c], own = cell && grid.place.get(cell)?.cols === 1 ? said(cell) : null;
      if (own) return own;
    }
    return said(cols[c]);
  });
}

/** All the widths together, when every column says its own in the same unit. */
function totalOf(widths: (Width | null)[]): number | null {
  const unit = widths[0]?.unit;
  return widths.every((w) => w !== null && w.unit === unit) ? widths.reduce((sum, w) => sum + (w?.size ?? 0), 0) : null;
}

function columnCell(like: HTMLTableCellElement | undefined, heading: boolean, wide: boolean): HTMLTableCellElement {
  let cell: HTMLTableCellElement;
  if (heading) {
    cell = document.createElement("th");
    for (const attr of KEPT) { const value = like?.getAttribute(attr); if (value) cell.setAttribute(attr, value); }
    cell.append(document.createElement("br"));
  } else cell = emptyCell(like, 1);
  if (wide) { cell.style.removeProperty("width"); cell.style.removeProperty("min-width"); cell.removeAttribute("width"); } // a cell across columns says all of theirs
  return cell;
}

/** Adds an empty column left or right of cell's, shaped like it; the caret goes in it, in cell's row. */
export function addColumn(cell: HTMLTableCellElement, where: "left" | "right"): Range | null {
  const table = cell.closest("table"), row = cell.parentElement;
  if (!table || !(row instanceof HTMLTableRowElement)) return null;
  const grids = gridsOf(table), width = grids[0]?.width ?? 0;
  const place = grids.map((g) => g.place.get(cell)).find((p) => p);
  if (!place) return null;
  const line = where === "left" ? place.col : place.col + place.cols; // the new column goes just before grid column `line`
  const near = where === "left" ? line : line - 1;
  const cols = colsOf(table, width), widths = widthsOf(grids, cols, width);
  const total = totalOf(widths), beside = widths[near];
  const share = total && beside ? total / (total + beside.size) : 1; // what each keeps, so the table stays as wide
  const grown = (unit: string) => (total && beside?.unit === unit ? beside.size : 0);
  let caret: HTMLTableCellElement | undefined;
  for (const grid of grids) {
    settleSpans(grid);
    for (const c of grid.place.keys()) resize(c, (size) => size * share);
    const wider = new Set<HTMLTableCellElement>();
    grid.rows.forEach((r, y) => {
      const left = grid.at[y]?.[line - 1], right = grid.at[y]?.[line];
      if (left && left === right) { wider.add(left); return; }
      if (line > 0 && !left) return; // a row that ends before it
      const like = (where === "left" ? right : left) ?? left ?? right;
      const added = columnCell(like, isHeaderRow(r) && r.cells.length > 0, (like && grid.place.get(like)?.cols) !== 1);
      r.insertBefore(added, [...r.cells].find((c) => (grid.place.get(c)?.col ?? 0) >= line) ?? null);
      if (r === row) caret = added;
    });
    for (const c of wider) {
      c.colSpan = (grid.place.get(c)?.cols ?? 1) + 1;
      resize(c, (size, unit) => size + grown(unit) * share);
    }
  }
  const col = cols[near];
  if (col) {
    for (const c of cols) resize(c, (size) => size * share);
    if (where === "left") col.before(col.cloneNode()); else col.after(col.cloneNode());
  }
  return caretInto(caret ?? cell);
}

/** Takes cell's column out (the first it covers), the caret to the next one in its row; the table's only column takes the table with it. */
export function deleteColumn(cell: HTMLTableCellElement): Range | null {
  const table = cell.closest("table"), row = cell.parentElement;
  if (!table || !(row instanceof HTMLTableRowElement)) return null;
  const grids = gridsOf(table), width = grids[0]?.width ?? 0;
  const at = grids.map((g) => g.place.get(cell)).find((p) => p)?.col;
  if (at === undefined) return null;
  if (width <= 1) return removeTable(table);
  const cols = colsOf(table, width), widths = widthsOf(grids, cols, width);
  const total = totalOf(widths), gone = widths[at];
  // Parts of the message's width: the others share it. In pixels or points the table gets narrower, as in Word.
  const share = total && gone?.unit === "%" && total > gone.size ? total / (total - gone.size) : 1;
  const lost = (unit: string) => (total && gone?.unit === unit ? gone.size : 0);
  let to: HTMLTableCellElement | undefined;
  for (const grid of grids) {
    settleSpans(grid);
    const y = grid.rows.indexOf(row);
    if (y >= 0) to = [...(grid.at[y] ?? []).slice(at + 1), ...(grid.at[y] ?? []).slice(0, at).reverse()].find((c) => c !== undefined && (c !== cell || (grid.place.get(c)?.cols ?? 1) > 1));
    for (const [c, p] of grid.place) {
      if (p.col > at || p.col + p.cols <= at) { resize(c, (size) => size * share); continue; }
      if (p.cols === 1) { c.remove(); continue; }
      if (p.cols === 2) c.removeAttribute("colspan"); else c.colSpan = p.cols - 1;
      resize(c, (size, unit) => (size - lost(unit)) * share);
    }
    // A row left with no cell of its own, and none reaching into it from above.
    grid.rows.forEach((r, i) => { if (r.cells.length === 0 && !grid.at[i]?.some((c) => c?.isConnected)) r.remove(); });
  }
  cols.forEach((c, i) => { if (i === at) c.remove(); else resize(c, (size) => size * share); });
  if (![...table.rows].some((r) => r.cells.length > 0)) return removeTable(table);
  return caretInto(to?.isConnected ? to : table.rows[0]?.cells[0] ?? cell);
}

// Resizing a table's columns in the message, as in Outlook and Word: drag a
// column's right edge (the pointer shows ↔ there). The width is kept on each
// of the column's cells, as a style and as Outlook's width, so the email
// shows it too (1.141.0). Letting go sets every column to the width it is
// shown at, as Outlook does: the message box fits a wide table to itself,
// and the email would otherwise show it wider than it looked here. A table of
// candidates' widths are kept for the next one too (tableWidths.ts).
//
// The dragged column has the width it is dragged to: the others give it room,
// down to their longest word, and then the table gets wider than the message,
// which scrolls sideways (1.302.0: in the narrow docked window a table of
// candidates has no room to give from the start, and a drag changed nothing).
// The least width that holds a column is for this box alone: the server takes
// it out of the email.
import { useRef, type RefObject } from "react";

import { keepWidths, ownTables } from "./tableWidths";

const EDGE = 5; // how near (px) a cell's edge the pointer must be
const MIN_WIDTH = 30;

/** The cell whose right edge is at x (the pointer over that cell or just inside the next one), if any. */
export function edgeCell(target: EventTarget | null, x: number, box: HTMLElement): HTMLTableCellElement | null {
  if (!(target instanceof Element)) return null;
  const cell = target.closest("td, th");
  if (!(cell instanceof HTMLTableCellElement) || !box.contains(cell)) return null;
  // A table with merged cells (one pasted, 1.208.1) has no column at the same place in every row: not resized.
  if ([...cell.closest("table")?.querySelectorAll("td, th") ?? []].some((c) => c instanceof HTMLTableCellElement && (c.colSpan > 1 || c.rowSpan > 1))) return null;
  const { left, right } = cell.getBoundingClientRect();
  if (Math.abs(right - x) <= EDGE) return cell;
  const before = cell.previousElementSibling;
  return Math.abs(x - left) <= EDGE && before instanceof HTMLTableCellElement ? before : null;
}

/** Sets the width of cell's column: the same place in every row (these tables merge no cells). Held: also where the table has less room. */
export function setColumnWidth(cell: HTMLTableCellElement, width: number, held = false) {
  const px = Math.max(MIN_WIDTH, Math.round(width));
  const table = cell.closest("table");
  const at = cell.cellIndex;
  for (const row of table ? Array.from(table.rows) : []) {
    const c = row.cells[at];
    if (!c) continue;
    c.style.width = `${String(px)}px`;
    if (held) c.style.minWidth = `${String(px)}px`; else c.style.removeProperty("min-width");
    c.setAttribute("width", String(px));
  }
}

/** Every column of cell's table set to the width it is shown at. */
function keepShownWidths(cell: HTMLTableCellElement, held: boolean) {
  const first = cell.closest("table")?.rows[0];
  const widths = Array.from(first?.cells ?? []).map((c) => [c, widthOf(c)] as const); // all measured before any changes
  for (const [c, width] of widths) setColumnWidth(c, width, held);
}

/** Whether the table is wider than the room for it, so that no column of it has any to give. */
function overflows(table: HTMLTableElement): boolean {
  return !!table.parentElement && table.getBoundingClientRect().width > widthOf(table.parentElement) + 1;
}

/**
 * The table made ready for a drag of one of its columns: the others hold the width they are shown at in a table wider
 * than the message, and else let go of theirs, to give it room. The widths are kept on the cells alone: those a quoted
 * table (from Excel or Google Sheets) says beside its rows (<col width>) outweigh a cell's, so a drag would not show
 * (1.253.17); nor would it in a table as wide as the message (1.260.0), which would share it out over all the columns.
 */
function widthsOnCells(cell: HTMLTableCellElement) {
  const table = cell.closest("table");
  if (!table) return;
  const cols = [...table.querySelectorAll(":scope > colgroup, :scope > col")];
  const part = (table.style.width || table.getAttribute("width"))?.endsWith("%");
  const wide = overflows(table);
  if (wide || part || cols.length > 0) keepShownWidths(cell, wide);
  else for (const c of [...table.rows].flatMap((r) => [...r.cells])) if (c.style.width) c.style.removeProperty("min-width");
  cols.forEach((c) => { c.remove(); });
  if (part) { table.style.removeProperty("width"); table.removeAttribute("width"); }
}

/** The width inside the padding and the lines, as a style's width says it: a cell's, where the drag starts from. */
function widthOf(el: Element): number {
  const style = getComputedStyle(el), px = (value: string) => parseFloat(value) || 0;
  const lines = px(style.borderLeftWidth) + px(style.borderRightWidth); // a line two cells share is half in each
  return el.getBoundingClientRect().width - px(style.paddingLeft) - px(style.paddingRight) - (style.borderCollapse === "collapse" ? lines / 2 : lines);
}

/** The message box's pointer handlers; done is told once a column was resized. */
export function useTableResize(box: RefObject<HTMLDivElement | null>, done: () => void, off: boolean) {
  const drag = useRef<{ cell: HTMLTableCellElement; x: number; width: number; moved: boolean } | null>(null);
  const end = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const { cell, moved } = drag.current;
    const table = cell.closest("table");
    if (moved && table && box.current) {
      const own = ownTables(box.current).includes(table);
      keepShownWidths(cell, own || overflows(table));
      if (own) keepWidths(table);
    }
    drag.current = null;
    box.current?.classList.remove("col-resizing");
    if (box.current?.hasPointerCapture(e.pointerId)) box.current.releasePointerCapture(e.pointerId);
    if (moved) done();
  };
  return {
    onPointerMove: (e: React.PointerEvent) => {
      const el = box.current;
      if (!el || off) return;
      const d = drag.current;
      if (d) {
        if (!d.moved) { d.moved = true; widthsOnCells(d.cell); } // a click on the edge changes nothing
        setColumnWidth(d.cell, d.width + e.clientX - d.x, true);
        return;
      }
      el.classList.toggle("col-edge", edgeCell(e.target, e.clientX, el) !== null);
    },
    onPointerDown: (e: React.PointerEvent) => {
      const el = box.current;
      const cell = el && !off && e.button === 0 ? edgeCell(e.target, e.clientX, el) : null;
      if (!el || !cell) return;
      e.preventDefault(); // a drag, not the caret or a selection
      el.setPointerCapture(e.pointerId);
      el.classList.add("col-resizing");
      drag.current = { cell, x: e.clientX, width: widthOf(cell), moved: false };
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
}

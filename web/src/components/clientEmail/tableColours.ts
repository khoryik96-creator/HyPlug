// The colours of a table in the message (1.262.0): the shading of the cells
// the caret or selection is in, and the colour of the table's lines. On each
// cell, as every mail app draws them.
import { cellAt } from "./tableRows";

export type Colour = { name: string; value: string };
export const SHADES: Colour[] = [
  { name: "No shading", value: "" }, { name: "Lilac", value: "#f0edf9" }, { name: "Grey", value: "#f3f4f6" }, { name: "Blue", value: "#dbeafe" },
  { name: "Green", value: "#dcfce7" }, { name: "Yellow", value: "#fef9c3" }, { name: "Pink", value: "#fce7f3" },
];
export const LINES: Colour[] = [
  { name: "Light grey", value: "#c8c8d0" }, { name: "Dark grey", value: "#6b7280" }, { name: "Black", value: "#000000" }, { name: "Purple", value: "#7352d8" },
  { name: "Blue", value: "#2563eb" }, { name: "Green", value: "#16a34a" },
];

/** The cells of the caret's table the selection takes in; the caret's own when nothing is selected. */
function cellsAt(box: HTMLElement, selection: Range | null): HTMLTableCellElement[] {
  const cell = cellAt(box, selection), table = cell?.closest("table");
  if (!cell || !table || !selection || selection.collapsed) return cell ? [cell] : [];
  const cells = [...table.rows].flatMap((r) => [...r.cells]).filter((c) => selection.intersectsNode(c));
  return cells.length > 0 ? cells : [cell];
}

const tidy = (el: Element) => { if (el.getAttribute("style") === "") el.removeAttribute("style"); };

export function shadeCells(box: HTMLElement, selection: Range | null, colour: string) {
  for (const cell of cellsAt(box, selection)) {
    cell.removeAttribute("bgcolor");
    cell.style.removeProperty("background");
    cell.style.removeProperty("background-color");
    if (colour) cell.style.backgroundColor = colour;
    tidy(cell);
  }
}

const drawn = (el: HTMLElement) => ["top", "right", "bottom", "left"].some((side) => el.style.getPropertyValue(`border-${side}-style`));

/** Colours the lines of the caret's table: those it has (a pasted one may have none above or beside), or lines all round when it says none. */
export function colourLines(box: HTMLElement, selection: Range | null, colour: string) {
  const table = cellAt(box, selection)?.closest("table");
  if (!table) return;
  if (drawn(table)) table.style.borderColor = colour;
  for (const cell of [...table.rows].flatMap((r) => [...r.cells])) {
    if (drawn(cell)) cell.style.borderColor = colour; else cell.style.border = `1px solid ${colour}`;
  }
}

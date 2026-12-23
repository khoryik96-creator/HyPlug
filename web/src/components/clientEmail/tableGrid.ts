// A table's rows as a grid of columns, for adding and taking out rows in a
// table whose cells reach across rows or columns (one pasted from another
// email, 1.246.0): each cell's place is where it starts, and every place it
// covers is known, so a new row gets a cell for each column left open and a
// cell across rows grows or shrinks around it.

/** Where a cell starts, and the places it covers. */
export type Place = { row: number; col: number; rows: number; cols: number };

export type Grid = {
  rows: HTMLTableRowElement[];
  /** The cell covering each row's each column, if any. */
  at: (HTMLTableCellElement | undefined)[][];
  place: Map<HTMLTableCellElement, Place>;
  width: number;
};

/**
 * The grid of a group of rows (a table's head or body: a cell never reaches
 * out of its group). A cell across rows reaches at most to the group's end,
 * rowspan="0" right to it, as browsers draw them; the table is as wide as the
 * columns cells start in, so a title cell across "100%" of them (colspan
 * 100) does not make a hundred columns (1.246.0). atLeast: as wide as the
 * table's other groups (a head of one title cell over a body of four).
 */
export function gridOf(group: HTMLTableSectionElement | HTMLTableElement, atLeast = 0): Grid {
  const rows = [...group.rows];
  const at: (HTMLTableCellElement | undefined)[][] = rows.map(() => []);
  const place = new Map<HTMLTableCellElement, Place>();
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of row.cells) {
      while (at[r]?.[c]) c++;
      const left = rows.length - r;
      const spanRows = cell.rowSpan === 0 ? left : Math.max(1, Math.min(cell.rowSpan, left));
      const spanCols = Math.max(1, cell.colSpan || 1);
      place.set(cell, { row: r, col: c, rows: spanRows, cols: spanCols });
      for (let y = r; y < r + spanRows; y++) for (let x = c; x < c + spanCols; x++) (at[y] ??= [])[x] = cell;
      c += spanCols;
    }
  });
  const width = Math.max(atLeast, ...[...place.values()].map((p) => p.col + 1));
  for (const p of place.values()) p.cols = Math.min(p.cols, width - p.col);
  for (const line of at) line.length = Math.min(line.length, width);
  return { rows, at, place, width };
}

/** The rows a row's cells can reach across: its head or body (a cell across rows never leaves it), else the table. */
export function groupOf(row: HTMLTableRowElement, table: HTMLTableElement): HTMLTableSectionElement | HTMLTableElement {
  return row.parentElement instanceof HTMLTableSectionElement ? row.parentElement : table;
}

/** The grids of all the table's groups, each as wide as the table. */
export function gridsOf(table: HTMLTableElement): Grid[] {
  const groups = [...new Set([...table.rows].map((row) => groupOf(row, table)))];
  const width = Math.max(0, ...groups.map((group) => gridOf(group).width));
  return groups.map((group) => gridOf(group, width));
}

/** Writes each cell's rows as drawn back where the attribute says more (or 0): a row added at the end is not swallowed. */
export function settleSpans(grid: Grid) {
  for (const [cell, p] of grid.place) {
    if (cell.rowSpan !== 0 && cell.rowSpan <= p.rows) continue;
    if (p.rows === 1) cell.removeAttribute("rowspan"); else cell.rowSpan = p.rows;
  }
}

/** Cells across rows that cross the line just above grid row `line`: they cover the rows either side of it. */
export function crossing(grid: Grid, line: number): HTMLTableCellElement[] {
  return [...grid.place].filter(([, p]) => p.row < line && p.row + p.rows > line).map(([c]) => c);
}

/** The cell at `col` of grid row `row`, or the nearest one in that row (the row may have fewer columns). */
export function cellNear(grid: Grid, row: number, col: number): HTMLTableCellElement | undefined {
  const line = grid.at[row] ?? [];
  for (let d = 0; d <= Math.max(col, grid.width); d++) {
    const cell = line[col - d] ?? line[col + d];
    if (cell) return cell;
  }
  return undefined;
}

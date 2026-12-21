// A table's rows as a grid of columns, for adding and taking out rows in a
// table whose cells reach across rows or columns (one pasted from another
// email, 1.244.0): each cell's place is where it starts, and every place it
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

/** The grid of a group of rows (a table's head or body: a cell never reaches out of its group). */
export function gridOf(group: HTMLTableSectionElement | HTMLTableElement): Grid {
  const rows = [...group.rows];
  const at: (HTMLTableCellElement | undefined)[][] = rows.map(() => []);
  const place = new Map<HTMLTableCellElement, Place>();
  let width = 0;
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of row.cells) {
      while (at[r]?.[c]) c++;
      const spanRows = Math.max(1, Math.min(cell.rowSpan || 1, rows.length - r));
      const spanCols = Math.max(1, cell.colSpan || 1);
      place.set(cell, { row: r, col: c, rows: spanRows, cols: spanCols });
      for (let y = r; y < r + spanRows; y++) for (let x = c; x < c + spanCols; x++) (at[y] ??= [])[x] = cell;
      c += spanCols;
      width = Math.max(width, c);
    }
  });
  return { rows, at, place, width };
}

/** Cells across rows that cross the line just above grid row `line`: they cover the rows either side of it. */
export function crossing(grid: Grid, line: number): HTMLTableCellElement[] {
  return [...grid.place].filter(([, p]) => p.row < line && p.row + p.rows > line).map(([c]) => c);
}

/** The cell at `col` of grid row `row`, or the nearest one in that row (the row may have fewer columns). */
export function cellNear(grid: Grid, row: number, col: number): HTMLTableCellElement | undefined {
  const line = grid.at[row] ?? [];
  for (let d = 0; d < grid.width; d++) {
    const cell = line[col - d] ?? line[col + d];
    if (cell) return cell;
  }
  return undefined;
}

import type { ReactNode } from "react";

import { type CandidateSort, flipSort, SORTABLE, sortOf } from "./search/candidateSearch";
import type { Column } from "./candidateColumns";
import type { ColumnMove } from "./useColumnMove";
import type { ColumnWidths } from "./useColumnWidths";

/**
 * A column header; for sortable columns, a button that sorts (and flips) the
 * list, like a spreadsheet. With no sort (null: best match first, searching by
 * meaning), every header is plain.
 */
export function SortHeader({ column, label, sort, onSort, canSeeSalary, widths, move, before }: {
  column: string; label: string; sort: CandidateSort | null; onSort: (s: CandidateSort) => void; canSeeSalary: boolean; widths: ColumnWidths;
  /** Given, the heading can be dragged to move the column. */
  move?: ColumnMove<Column>;
  /** Before its name (the tick box for everyone). */
  before?: ReactNode;
}) {
  const sortable = SORTABLE[column];
  const edge = widths.handle(column, label);
  const moving = move?.props(column as Column); // only given for the chosen columns
  if (!sortable || sort === null || (sortable.salary && !canSeeSalary)) return <th {...widths.head(column, label)} {...moving}>{before}{label}{edge}</th>;
  const way = sortOf(sort, column);
  return (
    <th {...widths.head(column, label)} {...moving} aria-sort={way ?? "none"}>
      {before}
      <button type="button" className={`sort-header${way ? " on" : ""}`} onClick={() => { onSort(flipSort(sort, column)); }}>
        {label}<SortIcon way={way} />
      </button>
      {edge}
    </th>
  );
}

// The mark beside a sortable column's name: two arrows, up and down, big
// enough to see at a glance. The list's order lights up its arrow: up for
// A to Z, shortest, lowest or oldest first; down for the other way.
export function SortIcon({ way }: { way: "ascending" | "descending" | undefined }) {
  return (
    <svg className="sort-arrow" viewBox="0 0 10 16" width="10" height="16" aria-hidden="true" data-way={way ?? "none"}>
      <path className={way === "ascending" ? "lit" : undefined} d="M5 1.5 9.2 6.8H.8z" />
      <path className={way === "descending" ? "lit" : undefined} d="M5 14.5.8 9.2h8.4z" />
    </svg>
  );
}

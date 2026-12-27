// The contacts' and companies' lists (the owner's ask, 24 Dec 2026): Columns
// chooses which columns are shown after the name (unticked ones are hidden),
// kept in the browser as their order already is (useStoredOrder); and a
// sortable column's heading sorts the list by it, again Z to A, as the
// candidates' list does. The order chosen is kept too.
import { type ReactNode, useState } from "react";

import { SortIcon } from "./SortHeader";
import { type ColumnMove, useStoredOrder } from "./useColumnMove";
import type { ColumnWidths } from "./useColumnWidths";

const HIDDEN = "hiringplug.columnsHidden.";
const SORT = "hiringplug.listSort.";

/** What was kept (null: nothing was). */
function readList(key: string): string[] | null {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null;
  } catch { return null; }
}

function store(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch { /* only a convenience */ }
}

/**
 * A list's columns: all of them in the person's order, those shown (not hidden), and the changes to them.
 * off: hidden until ticked (1.286.0). Who had chosen or moved columns before keeps every one they had.
 */
export function useListColumns<T extends string>(table: string, columns: T[], off: readonly T[] = []) {
  const order = useStoredOrder<T>(table, columns);
  const [hidden, setHidden] = useState<string[]>(() => readList(HIDDEN + table) ?? (order.changed ? [] : [...off]));
  // With columns off by default, showing every one is a choice to keep too.
  const keep = (next: string[]) => { setHidden(next); store(HIDDEN + table, next.length > 0 || off.length > 0 ? JSON.stringify(next) : null); };
  const isHidden = (c: T) => hidden.includes(c);
  return {
    /** Every column, in the person's order. */
    all: order.order,
    /** Those shown, in that order. */
    shown: order.order.filter((c) => !isHidden(c)),
    isHidden,
    /** Not as the list comes: moved or hidden. */
    changed: order.changed || columns.some((c) => isHidden(c) !== off.includes(c)),
    orderChanged: order.changed,
    /** The shown columns moved (dragging a heading): the hidden ones keep their places after them. */
    move: (shown: T[]) => { order.save([...shown, ...order.order.filter((c) => !shown.includes(c))]); if (off.length > 0) keep(hidden); },
    show: (c: T, on: boolean) => { keep(on ? hidden.filter((h) => h !== c) : [...hidden, c]); },
    resetOrder: () => { order.reset(); if (off.length > 0) keep(hidden); },
    reset: () => { order.reset(); setHidden([...off]); store(HIDDEN + table, null); },
  };
}
export type ListColumns<T extends string> = ReturnType<typeof useListColumns<T>>;

/** Columns: a small icon beside Possible duplicates opening the columns to tick (shown) or untick (hidden). */
export function ListColumnPicker<T extends string>({ columns, labels }: { columns: ListColumns<T>; labels: Record<T, string> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="column-picker">
      <button type="button" className="tool-btn" aria-label="Columns" title="Choose the columns" aria-expanded={open} onClick={() => { setOpen(!open); }}>
        <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M6.2 2.5v11M9.8 2.5v11" /></svg>
      </button>
      {open && (
        <div className="panel column-menu" role="group" aria-label="Columns" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
          <p className="small muted">Shown after the name. To change the order, drag a column&rsquo;s heading in the list.</p>
          {columns.all.map((col) => (
            <div key={col} className="column-choice">
              <label><input type="checkbox" checked={!columns.isHidden(col)} onChange={(e) => { columns.show(col, e.target.checked); }} /> {labels[col]}</label>
            </div>
          ))}
          <div className="row">
            <button type="button" disabled={!columns.changed} onClick={columns.reset}>Back to the default</button>
            <button type="button" className="primary" onClick={() => { setOpen(false); }}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A list's order, kept in the browser: "newest", or a column's key, or the key and "_desc" (Z to A). */
export function useListSort<S extends string>(table: string, allowed: readonly S[]) {
  const [sort, setSort] = useState<S | "newest">(() => {
    try {
      const v = window.localStorage.getItem(SORT + table);
      return v && (allowed as readonly string[]).includes(v) ? v as S : "newest";
    } catch { return "newest"; }
  });
  return { sort, set: (s: S | "newest") => { setSort(s); store(SORT + table, s === "newest" ? null : s); } };
}

/**
 * A heading: for a column the list sorts by, a button that sorts by it A to Z, pressed again Z to A (its arrows
 * say which), and a third time back to newest first (review of 1.265.0: the order was kept for good); for
 * another, plain. widths and move as on every list's headings.
 */
export function ListSortHeader({ column, label, sort, sortable, onSort, widths, move, before, children }: {
  column: string; label: string; sort: string; sortable: boolean; onSort: (s: string) => void; widths: ColumnWidths;
  move?: ReturnType<ColumnMove["props"]>; children?: ReactNode;
  /** Before its name (the tick box for every row). */
  before?: ReactNode;
}) {
  const edge = widths.handle(column, label);
  if (!sortable) return <th {...widths.head(column, label)} {...move}>{before}{label}{children}{edge}</th>;
  const way = sort === column ? "ascending" : sort === `${column}_desc` ? "descending" : undefined;
  const next = way === "ascending" ? `${column}_desc` : way === "descending" ? "newest" : column;
  const says = way === "ascending" ? "Sort Z to A" : way === "descending" ? "Back to newest first" : "Sort A to Z";
  return (
    <th {...widths.head(column, label)} {...move} aria-sort={way ?? "none"}>
      {before}
      <button type="button" className={`sort-header${way ? " on" : ""}`} title={says} onClick={() => { onSort(next); }}>
        {label}<SortIcon way={way} />
      </button>
      {edge}
    </th>
  );
}

/** Records joined from pages, each once (the first time it comes). */
export function onceEach<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
}

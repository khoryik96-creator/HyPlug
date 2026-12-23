// Insert table on the message's toolbar, as in Outlook (1.260.0): point at how
// many columns and rows on a small grid (or go there with the arrow keys and
// press Enter), or write the numbers for a bigger one.
import { useState } from "react";

import { InsertTableIcon } from "../ActionIcons";
import type { EditMessage } from "./editorEdits";
import { insertTable, MOST_COLUMNS, MOST_ROWS } from "./tableNew";
import { ToolPopover } from "./ToolPopover";

const GRID_COLUMNS = 10;
const GRID_ROWS = 8;

export function InsertTable({ className, disabled, edit }: { className: string; disabled: boolean; edit: EditMessage }) {
  return (
    <ToolPopover label="Insert table" kind="dialog" disabled={disabled} className={className} icon={<InsertTableIcon />}>
      {(close) => <TablePicker onPick={(columns, rows, heading) => { close(); edit((box, at) => insertTable(box, at, { columns, rows, heading })); }} />}
    </ToolPopover>
  );
}

const within = (n: number, most: number) => Math.min(most, Math.max(1, Math.round(n) || 1));

function TablePicker({ onPick }: { onPick: (columns: number, rows: number, heading: boolean) => void }) {
  const [columns, setColumns] = useState("3");
  const [rows, setRows] = useState("3");
  const [heading, setHeading] = useState(true);
  const across = within(Number(columns), MOST_COLUMNS), down = within(Number(rows), MOST_ROWS);
  const size = (c: number, r: number) => { setColumns(String(c)); setRows(String(r)); };
  const pick = () => { onPick(across, down, heading); };
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (!by) return;
    e.preventDefault();
    const c = Math.min(GRID_COLUMNS, within(across + (by[0] ?? 0), GRID_COLUMNS)), r = Math.min(GRID_ROWS, within(down + (by[1] ?? 0), GRID_ROWS));
    size(c, r);
    e.currentTarget.querySelector<HTMLElement>(`[data-at="${String(c)}x${String(r)}"]`)?.focus();
  };
  const number = (label: string, value: string, set: (v: string) => void, most: number) => (
    <label>{label}
      <input type="number" inputMode="numeric" min={1} max={most} value={value} onChange={(e) => { set(e.target.value); }}
        onBlur={() => { set(String(within(Number(value), most))); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); pick(); } }} />
    </label>
  );
  return (
    <>
      <strong className="table-size" aria-live="polite">{across} x {down} table</strong>
      {/* One stop for Tab: the arrow keys move in it. */}
      <div className="table-grid" role="group" aria-label="Table size" onKeyDown={move}>
        {Array.from({ length: GRID_ROWS * GRID_COLUMNS }, (_, i) => {
          const c = (i % GRID_COLUMNS) + 1, r = Math.floor(i / GRID_COLUMNS) + 1;
          const here = c === Math.min(across, GRID_COLUMNS) && r === Math.min(down, GRID_ROWS);
          return <button key={i} type="button" data-at={`${String(c)}x${String(r)}`} data-first={here ? "" : undefined} tabIndex={here ? 0 : -1}
            className={c <= across && r <= down ? "on" : undefined} aria-label={`${String(c)} ${c === 1 ? "column" : "columns"}, ${String(r)} ${r === 1 ? "row" : "rows"}`}
            onMouseEnter={() => { size(c, r); }} onClick={() => { onPick(c, r, heading); }} />;
        })}
      </div>
      <div className="table-numbers">
        {number("Columns", columns, setColumns, MOST_COLUMNS)}
        {number("Rows", rows, setRows, MOST_ROWS)}
      </div>
      <label className="check"><input type="checkbox" checked={heading} onChange={(e) => { setHeading(e.target.checked); }} /> First row is a heading</label>
      <button type="button" className="primary" onClick={pick}>Insert table</button>
    </>
  );
}

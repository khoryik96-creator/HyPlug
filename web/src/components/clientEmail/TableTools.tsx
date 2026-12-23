// The tools of the table the caret is in, at the toolbar's end while it is
// there: rows (1.246.0), columns, colours and taking the table out (1.262.0).
import type { ReactNode } from "react";

import { ColumnLeftIcon, ColumnRightIcon, DeleteColumnIcon, DeleteRowIcon, DeleteTableIcon, RowAboveIcon, RowBelowIcon, TableColoursIcon } from "../ActionIcons";
import type { EditMessage } from "./editorEdits";
import { addColumn, deleteColumn } from "./tableColumns";
import { type Colour, colourLines, LINES, SHADES, shadeCells } from "./tableColours";
import { addRow, caretInto, cellAt, deleteRow, removeTable } from "./tableRows";
import { ToolPopover } from "./ToolPopover";

export function TableTools({ spot, toolClass, edit }: { spot: "header" | "body"; toolClass: string; edit: EditMessage }) {
  const className = `${toolClass} format-tool icon-tool`;
  const tool = (label: string, icon: ReactNode, change: (cell: HTMLTableCellElement) => Range | null) => (
    <button type="button" className={className} aria-label={label} data-tip={label} onMouseDown={(e) => { e.preventDefault(); }}
      onClick={() => { edit((box, at) => { const cell = cellAt(box, at); return cell && change(cell); }); }}>{icon}</button>
  );
  const row = (where: "above" | "below") => (cell: HTMLTableCellElement) => { const first = addRow(cell, where); return first && caretInto(first); };
  const colours = (title: string, choices: Colour[], put: (colour: string) => void) => (
    <div role="group" aria-label={title}>
      <span className="muted small" aria-hidden="true">{title}</span>
      <span className="swatches">{choices.map(({ name, value }) => (
        <button key={name} type="button" role="menuitem" aria-label={`${title}: ${name}`} title={name} className={value ? undefined : "none"}
          style={{ background: value || undefined }} onClick={() => { put(value); }} />
      ))}</span>
    </div>
  );
  return (
    <span className="table-tools" role="group" aria-label="Table">
      {/* No row above the headings, nor taking them out: they stay the table's first row. */}
      {spot === "body" && tool("Row above", <RowAboveIcon />, row("above"))}
      {tool("Row below", <RowBelowIcon />, row("below"))}
      {spot === "body" && tool("Delete row", <DeleteRowIcon />, deleteRow)}
      {tool("Column left", <ColumnLeftIcon />, (cell) => addColumn(cell, "left"))}
      {tool("Column right", <ColumnRightIcon />, (cell) => addColumn(cell, "right"))}
      {tool("Delete column", <DeleteColumnIcon />, deleteColumn)}
      <ToolPopover label="Table colours" kind="menu" className={className} icon={<TableColoursIcon />}>
        {(close) => <>
          {colours("Cell shading", SHADES, (value) => { close(); edit((box, at) => { shadeCells(box, at, value); return at; }); })}
          {colours("Table lines", LINES, (value) => { close(); edit((box, at) => { colourLines(box, at, value); return at; }); })}
        </>}
      </ToolPopover>
      {tool("Delete table", <DeleteTableIcon />, (cell) => { const table = cell.closest("table"); return table && removeTable(table); })}
    </span>
  );
}

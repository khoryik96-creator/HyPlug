import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RichEditor } from "./RichEditor";
import { gridOf } from "./tableGrid";
import { caretCell, caretIn } from "./tableRowsTestKit";

afterEach(() => { cleanup(); });

// Pasted tables with cells across rows: "Dana" covers the "Tax" row from above.
const COVERED = "<table><tbody><tr><td rowspan=\"2\">Dana</td><td>Audit</td></tr><tr><td>Tax</td></tr><tr><td>Arif</td><td>Audit2</td></tr></tbody></table>";

function editor(html: string) {
  render(<RichEditor html={html} resetKey={0} onChange={vi.fn()} />);
  return screen.getByRole("textbox", { name: "Message" });
}
const cellWith = (box: HTMLElement, text: string) => [...box.querySelectorAll("td")].find((c) => c.textContent === text) as HTMLTableCellElement;
/** The column a cell stands in, as the table is drawn. */
const columnOf = (box: HTMLElement, text: string) => {
  const cell = cellWith(box, text);
  return gridOf(cell.closest("tbody") as HTMLTableSectionElement).place.get(cell)?.col;
};
/** Each row's number of columns, counting those covered from above: the same in every row of a table that is not ragged. */
const widths = (box: HTMLElement) => {
  const grid = gridOf(box.querySelector("tbody") as HTMLTableSectionElement);
  return grid.rows.map((_, r) => (grid.at[r] ?? []).filter(Boolean).length);
};

describe("rows added beside cells across rows (1.246.0)", () => {
  it("Row below in a row covered from above: a cell for every column, the table not ragged", () => {
    const box = editor(COVERED);
    caretIn(box, "Tax");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    const added = box.querySelectorAll("tr")[2] as HTMLTableRowElement;
    expect(added.textContent).toBe("");
    expect(added.cells).toHaveLength(2);
    expect(widths(box)).toEqual([2, 2, 2, 2]);
    expect(caretCell()).toBe(added.cells[0]);
  });

  it("Row above in a row covered from above: the cell across rows grows over it, Tax stays in its column", () => {
    const box = editor(COVERED);
    caretIn(box, "Tax");
    fireEvent.click(screen.getByRole("button", { name: "Row above" }));
    expect(cellWith(box, "Dana").rowSpan).toBe(3);
    expect([...box.querySelectorAll("tr")].map((r) => r.textContent)).toEqual(["DanaAudit", "", "Tax", "ArifAudit2"]);
    expect(box.querySelectorAll("tr")[1]?.children).toHaveLength(1);
    expect(columnOf(box, "Tax")).toBe(1);
    expect(columnOf(box, "Arif")).toBe(0);
    expect(widths(box)).toEqual([2, 2, 2, 2]);
  });

  it("Row below in the middle of a cell across three rows: it grows to four, the rows below keep their columns", () => {
    const box = editor("<table><tbody><tr><td rowspan=\"3\">Dana</td><td>a</td></tr><tr><td>b</td></tr><tr><td>c</td></tr><tr><td>Arif</td><td>d</td></tr></tbody></table>");
    caretIn(box, "b");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    expect(cellWith(box, "Dana").rowSpan).toBe(4);
    expect([...box.querySelectorAll("tr")].map((r) => r.textContent)).toEqual(["Danaa", "b", "", "c", "Arifd"]);
    expect(columnOf(box, "c")).toBe(1);
    expect(columnOf(box, "Arif")).toBe(0);
    expect(widths(box)).toEqual([2, 2, 2, 2, 2]);
  });

  it("Tab in the last cell of a row covered from above adds a whole row", () => {
    const box = editor("<table><tbody><tr><td rowspan=\"2\">Dana</td><td>Audit</td></tr><tr><td>Tax</td></tr></tbody></table>");
    caretIn(box, "Tax");
    fireEvent.keyDown(box, { key: "Tab" });
    const added = box.querySelectorAll("tr")[2] as HTMLTableRowElement;
    expect(added.cells).toHaveLength(2);
    expect(widths(box)).toEqual([2, 2, 2]);
    expect(caretCell()).toBe(added.cells[0]);
  });

  it("a cell across columns in the caret's row: the new row's cell spans them too", () => {
    const box = editor("<table><tbody><tr><td>Dana</td><td>Audit</td><td>KL</td></tr><tr><td colspan=\"2\">Notes on both</td><td>PJ</td></tr></tbody></table>");
    caretIn(box, "Notes on both");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    const added = box.querySelectorAll("tr")[2] as HTMLTableRowElement;
    expect([...added.cells].map((c) => c.colSpan)).toEqual([2, 1]);
  });
});

describe("taking out a row where cells across rows overlap (1.246.0)", () => {
  it("moves a cell across rows starting in it down to its own column of the row below", () => {
    const box = editor("<table><tbody><tr><td rowspan=\"2\">Y</td><td>x</td><td>z</td></tr><tr><td rowspan=\"2\">A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></tbody></table>");
    caretIn(box, "B");
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    const rows = [...box.querySelectorAll("tr")];
    expect(rows.map((r) => [...r.cells].map((c) => c.textContent))).toEqual([["Y", "x", "z"], ["C", "A", "D"]]);
    expect(cellWith(box, "Y").rowSpan).toBe(1);
    expect(cellWith(box, "A").rowSpan).toBe(1);
    expect(widths(box)).toEqual([3, 3]);
    expect(caretCell(), "the same column of the row below").toBe(cellWith(box, "D"));
  });
});

describe("tables from other emails, drawn as browsers draw them (1.246.0)", () => {
  it("a title cell across \"100%\" of the columns does not make the new row a hundred cells wide", () => {
    const box = editor("<table><tbody><tr><td colspan=\"100%\">Shortlist for Maybank</td></tr><tr><td>Dana</td><td>Audit</td><td>KL</td></tr></tbody></table>");
    caretIn(box, "KL");
    fireEvent.keyDown(box, { key: "Tab" });
    expect(box.querySelectorAll("tr")[2]?.children, "Tab in the last cell").toHaveLength(3);
    caretIn(box, "Shortlist for Maybank");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    const below = box.querySelectorAll("tr")[1] as HTMLTableRowElement;
    expect([...below.cells].map((c) => c.colSpan), "under the title: one cell across the table's three columns").toEqual([3]);
  });

  it("keeps the caret in the message when the row below is narrower than the column it was in", () => {
    const box = editor("<p>Hi Mei,</p><table><tbody><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>d</td></tr></tbody></table>");
    caretIn(box, "c");
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect([...box.querySelectorAll("tr")].map((r) => r.textContent)).toEqual(["d"]);
    expect(caretCell(), "the narrower row's last cell").toBe(cellWith(box, "d"));
  });

  it("a cell across more rows than its body has stops at the body's end, so a row added at the end is not swallowed", () => {
    const box = editor("<table><tbody><tr><td rowspan=\"5\">Dana</td><td>a</td></tr><tr><td>b</td></tr><tr><td>c</td></tr></tbody></table>");
    caretIn(box, "c");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    expect(cellWith(box, "Dana").rowSpan, "written as drawn").toBe(3);
    expect(box.querySelectorAll("tr")[3]?.children).toHaveLength(2);
    expect(widths(box)).toEqual([2, 2, 2, 2]);
  });

  it("rowspan=\"0\" reaches to the body's end, as browsers draw it, and is written as its real number", () => {
    const box = editor("<table><tbody><tr><td rowspan=\"0\">Dana</td><td>a</td></tr><tr><td>b</td></tr><tr><td>c</td></tr></tbody></table>");
    caretIn(box, "b");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    expect(cellWith(box, "Dana").rowSpan, "over the new row too").toBe(4);
    expect([...box.querySelectorAll("tr")].map((r) => r.textContent)).toEqual(["Danaa", "b", "", "c"]);
    expect(columnOf(box, "c")).toBe(1);
    expect(widths(box)).toEqual([2, 2, 2, 2]);
  });
});

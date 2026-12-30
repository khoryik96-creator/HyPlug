import { afterEach, describe, expect, it } from "vitest";

import { insertTable } from "./tableNew";
import { addColumn, deleteColumn } from "./tableColumns";

const box = document.createElement("div");
document.body.append(box);
afterEach(() => { box.innerHTML = ""; });

const cell = (text: string) => [...box.querySelectorAll<HTMLTableCellElement>("td, th")].find((c) => c.textContent === text) as HTMLTableCellElement;
/** Each row's cells: H for a heading, its words (. for none), xN across columns, /N across rows. */
const shape = () => [...box.querySelectorAll("tr")].map((r) => [...r.cells].map((c) =>
  `${c.tagName === "TH" ? "H" : ""}${c.textContent || "."}${c.colSpan > 1 ? `x${String(c.colSpan)}` : ""}${c.rowSpan > 1 ? `/${String(c.rowSpan)}` : ""}`).join(" "));
const widths = (row = 0) => [...box.querySelectorAll("tr")[row]?.cells ?? []].map((c) => `${c.style.width} ${c.getAttribute("width") ?? ""}`.trim());
const caret = () => { const n = window.getSelection()?.getRangeAt(0).startContainer; return (n instanceof Element ? n : n?.parentElement)?.closest("td, th"); };

describe("adding and deleting columns (1.260.0)", () => {
  it("adds one left or right of the caret's, a heading over it, shaped like it, the caret in it", () => {
    box.innerHTML = '<table><thead><tr><th style="background-color:#f0edf9">Name</th><th>Notice</th></tr></thead>'
      + '<tbody><tr data-candidate-id="x"><td style="padding:6px 8px">Dana</td><td><span data-field="candidate.noticePeriod">1 month</span></td></tr><tr><td>Arif</td><td>2 weeks</td></tr></tbody></table>';
    addColumn(cell("Dana"), "right");
    expect(shape()).toEqual(["HName H. HNotice", "Dana . 1 month", "Arif . 2 weeks"]);
    const [heading, added] = [box.querySelectorAll("th")[1], box.querySelectorAll("td")[1]];
    expect(heading?.style.backgroundColor, "shaded as the headings are").toBe("rgb(240, 237, 249)");
    expect(added?.style.padding).toBe("6px 8px");
    expect(caret()).toBe(added);
    addColumn(cell("Name"), "left");
    expect(shape()).toEqual(["H. HName H. HNotice", ". Dana . 1 month", ". Arif . 2 weeks"]);
    expect(box.querySelectorAll("[data-field]"), "what marks a field is not copied").toHaveLength(1);
  });

  it("takes the caret's out, and the only column with its table", () => {
    box.innerHTML = "<p>Hi</p><table><thead><tr><th>Name</th><th>Notice</th></tr></thead><tbody><tr><td>Dana</td><td>1 month</td></tr></tbody></table><p>Bye</p>";
    deleteColumn(cell("Dana"));
    expect(shape()).toEqual(["HNotice", "1 month"]);
    expect(caret()?.textContent, "the next one in its row").toBe("1 month");
    deleteColumn(cell("1 month"));
    expect(box.innerHTML).toBe("<p>Hi</p><p>Bye</p>");
  });

  it("keeps merged cells whole: they grow, shrink or go around the column, a title over the table too", () => {
    const pasted = '<table><thead><tr><th colspan="100">Shortlist</th></tr></thead><tbody><tr><td rowspan="2">Dana</td><td colspan="2">Audit</td><td>A</td></tr><tr><td>B</td><td>C</td><td>D</td></tr><tr><td>Arif</td><td>E</td><td>F</td><td>G</td></tr></tbody></table>';
    box.innerHTML = pasted;
    addColumn(cell("B"), "right"); // through Audit, which covers B's column and C's
    expect(shape()).toEqual(["HShortlistx5", "Dana/2 Auditx3 A", "B . C D", "Arif E . F G"]);
    deleteColumn(cell("C"));
    expect(shape()).toEqual(["HShortlistx4", "Dana/2 Auditx2 A", "B . D", "Arif E . G"]);
    addColumn(cell("Dana"), "right");
    expect(shape(), "a cell in each row Dana covers").toEqual(["HShortlistx5", "Dana/2 . Auditx2 A", ". B . D", "Arif . E . G"]);
    deleteColumn(cell("Arif"));
    expect(shape(), "Dana goes with its column").toEqual(["HShortlistx4", ". Auditx2 A", ". B . D", ". E . G"]);
    box.innerHTML = pasted;
    addColumn(cell("Shortlist"), "right");
    expect(shape()[1], "right of a title over all: at the end").toBe("Dana/2 Auditx2 A .");
  });

  it("keeps the table as wide as it was: a new column takes its room from the others, and they share what one leaves", () => {
    insertTable(box, null, { rows: 2, columns: 4, heading: true });
    const first = () => box.querySelector("td") as HTMLTableCellElement;
    expect(widths(1)).toEqual(["25% 25%", "25% 25%", "25% 25%", "25% 25%"]);
    addColumn(first(), "right");
    expect(widths(1)).toEqual(Array(5).fill("20% 20%"));
    expect(widths(0)).toEqual(widths(1));
    deleteColumn(first());
    deleteColumn(first());
    expect(widths(1)).toEqual(Array(3).fill("33.33% 33%"));
    box.innerHTML = '<table><tbody><tr><td style="width:100px" width="100">A</td><td style="width:300px" width="300">B</td></tr><tr><td colspan="2" style="width:400px">All</td></tr></tbody></table>';
    addColumn(cell("B"), "right");
    expect(widths(), "dragged columns: the same 400 between them").toEqual(["57.14px 57", "171.43px 171", "171.43px 171"]);
    expect(widths(1), "a cell across two of them, and the new one's").toEqual(["228.57px", ""]);
    deleteColumn(cell("A"));
    expect(widths(), "narrower without one, as in Word").toEqual(["171.43px 171", "171.43px 171"]);
  });

  it("lets a column that holds its width hold the new one, so the table is no wider for a column added (1.302.0)", () => {
    const held = (px: number) => `style="width:${String(px)}px;min-width:${String(px)}px" width="${String(px)}"`;
    box.innerHTML = `<table><tbody><tr><td ${held(100)}>A</td><td ${held(300)}>B</td></tr><tr><td colspan="2" ${held(400)}>All</td></tr></tbody></table>`;
    addColumn(cell("B"), "right");
    const least = (row: number) => [...box.querySelectorAll("tr")[row]?.cells ?? []].map((c) => c.style.minWidth);
    expect(least(0)).toEqual(["57.14px", "171.43px", "171.43px"]);
    expect(least(1), "beside one across columns: not as wide as all of them").toEqual(["228.57px", ""]);
  });

  it("keeps a quoted table's own column list in step", () => {
    box.innerHTML = '<table><colgroup><col width="100"><col span="2" width="50"></colgroup><tbody><tr><td>A</td><td>B</td><td>C</td></tr></tbody></table>';
    addColumn(cell("A"), "right");
    expect([...box.querySelectorAll("col")].map((c) => c.getAttribute("width"))).toEqual(["67", "67", "33", "33"]);
    deleteColumn(cell("C"));
    expect(box.querySelectorAll("col")).toHaveLength(3);
  });
});

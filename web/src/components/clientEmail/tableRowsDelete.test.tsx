import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RichEditor } from "./RichEditor";
import { caretCell, caretIn, people, rowTexts, TABLE } from "./tableRowsTestKit";

afterEach(() => { cleanup(); });

describe("a row above, and taking a row out, in a table in the message (1.246.0)", () => {
  it("puts an empty row just above the caret's, shaped like it, the caret in its first cell, one step to undo", () => {
    const onChange = vi.fn();
    render(<RichEditor html={TABLE} resetKey={0} onChange={onChange} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    const before = box.innerHTML;
    caretIn(box, "Arif Rahman");
    fireEvent.click(screen.getByRole("button", { name: "Row above" }));
    expect(rowTexts(box)).toEqual(["Dana Lim", "", "Arif Rahman"]);
    const rows = box.querySelectorAll<HTMLTableRowElement>("tbody tr");
    const added = rows[1] as HTMLTableRowElement, below = rows[2] as HTMLTableRowElement;
    expect(added.hasAttribute("data-candidate-id")).toBe(false);
    expect([...added.cells].map((c) => c.getAttribute("style"))).toEqual([...below.cells].map((c) => c.getAttribute("style")));
    expect(added.querySelector("[data-field], [data-missing-detail]")).toBeNull();
    expect(caretCell()).toBe(added.cells[0]);
    expect(onChange).toHaveBeenLastCalledWith(box.innerHTML);
    fireEvent.keyDown(box, { key: "z", ctrlKey: true });
    expect(box.innerHTML).toBe(before);
  });

  it("offers neither a row above nor taking out in the header row: its headings stay the table's first row", () => {
    render(<RichEditor html={TABLE} resetKey={0} onChange={vi.fn()} />);
    caretIn(screen.getByRole("textbox", { name: "Message" }), "Notice period");
    const before = screen.getByRole("textbox", { name: "Message" }).innerHTML;
    for (const name of ["Row above", "Delete row"]) {
      const tool = screen.getByRole("button", { name });
      expect(tool.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(tool);
    }
    expect(screen.getByRole("textbox", { name: "Message" }).innerHTML).toBe(before);
    expect(screen.getByRole("button", { name: "Row below" }).getAttribute("aria-disabled")).toBeNull();
  });

  it("takes the caret's row out, the caret to the same column of the row below, or above for the last row; one step to undo", () => {
    const onChange = vi.fn();
    const three = TABLE.replace("</tbody>", '<tr><td style="padding:6px">Mei Tan</td><td>Immediate</td><td><br></td></tr></tbody>');
    render(<RichEditor html={three} resetKey={0} onChange={onChange} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    const before = box.innerHTML;
    caretIn(box, "1 month");
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect(rowTexts(box)).toEqual(["Arif Rahman", "Mei Tan"]);
    expect(caretCell(), "the row below, same column").toBe(box.querySelectorAll("tbody tr")[0]?.querySelectorAll("td")[1]);
    expect(onChange).toHaveBeenLastCalledWith(box.innerHTML);
    caretIn(box, "Immediate");
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect(rowTexts(box)).toEqual(["Arif Rahman"]);
    expect(caretCell(), "the last row: the one above").toBe(box.querySelectorAll("tbody tr")[0]?.querySelectorAll("td")[1]);
    fireEvent.keyDown(box, { key: "z", ctrlKey: true });
    fireEvent.keyDown(box, { key: "z", ctrlKey: true });
    expect(box.innerHTML).toBe(before);
  });

  it("takes the whole table out with its only row, or its only row under the headings", () => {
    render(<RichEditor html="<p>Hi Mei,</p><table><tbody><tr><td>Dana Lim</td><td>1 month</td></tr></tbody></table><p>Regards</p>" resetKey={0} onChange={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    caretIn(box, "1 month");
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect(box.querySelector("table")).toBeNull();
    expect(box.textContent).toBe("Hi Mei,Regards");
    expect(screen.queryByRole("group", { name: "Table" }), "no table, no row tools").toBeNull();
    cleanup();

    render(<RichEditor html={TABLE} resetKey={0} onChange={vi.fn()} />);
    const again = screen.getByRole("textbox", { name: "Message" });
    caretIn(again, "Dana Lim");
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect(again.querySelector("table"), "one row left under the headings").toBeTruthy();
    caretIn(again, "Arif Rahman");
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect(again.querySelector("table"), "headings alone say nothing").toBeNull();
    expect(again.textContent).toBe("Hi Mei,");
  });

  it("keeps a cell across rows in its place when a row it covers goes", () => {
    const html = `<table><tbody><tr><td rowspan="2">Dana Lim</td><td>Audit</td></tr><tr><td>Tax</td></tr><tr><td>Arif Rahman</td><td>Audit</td></tr></tbody></table>`;
    render(<RichEditor html={html} resetKey={0} onChange={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    caretIn(box, "Tax");
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect([...box.querySelectorAll("tr")].map((r) => r.textContent)).toEqual(["Dana LimAudit", "Arif RahmanAudit"]);
    expect(box.querySelector("td")?.rowSpan).toBe(1);
    caretIn(box, "Dana Lim");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    const first = box.querySelector("td") as HTMLTableCellElement;
    first.rowSpan = 2;
    caretIn(box, "Dana Lim");
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    const rows = [...box.querySelectorAll("tr")];
    expect(rows[0]?.firstElementChild?.textContent, "the cell across rows moves down to the row it covered").toBe("Dana Lim");
    expect((rows[0]?.firstElementChild as HTMLTableCellElement).rowSpan).toBe(1);
  });

  it("takes out a candidate's row, and the candidates changing later neither put it back nor break", () => {
    const props = { html: TABLE, resetKey: 0, onChange: vi.fn() };
    const { rerender } = render(<RichEditor {...props} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    const ids = people.map((p) => p.id ?? "");
    caretIn(box, "Dana Lim");
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect(rowTexts(box)).toEqual(["Arif Rahman"]);
    rerender(<RichEditor {...props} inserting={{ id: 1, html: "", managed: true, removeIds: [], order: [ids[1] ?? "", ids[0] ?? ""] }} />);
    expect(rowTexts(box), "reordered: not back").toEqual(["Arif Rahman"]);
    rerender(<RichEditor {...props} inserting={{ id: 2, html: "", managed: true, removeIds: [ids[0] ?? ""], order: [ids[1] ?? ""] }} />);
    expect(rowTexts(box), "taken off the list after: nothing else goes").toEqual(["Arif Rahman"]);
    rerender(<RichEditor {...props} inserting={{ id: 3, html: '<div data-candidate-summary="true"><table><tbody><tr data-candidate-id="x"><td>Mei Tan</td></tr></tbody></table></div>', managed: true }} />);
    expect([...box.querySelectorAll("table")].map((t) => t.textContent), "put in again: a new table below, the edited one as it was").toEqual([
      "CandidateNotice periodRemarkArif Rahman—", "Mei Tan"]);
  });
});

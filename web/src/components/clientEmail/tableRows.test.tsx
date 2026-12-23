import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RichEditor } from "./RichEditor";
import { caretCell, caretIn, people, rowTexts, TABLE } from "./tableRowsTestKit";

afterEach(() => { cleanup(); });

describe("adding a row below in a table in the message (1.246.0)", () => {
  it("shows Row below only while the caret is in a table's cell, as an icon with a tip when asked for icons", () => {
    render(<RichEditor compact iconTools html={TABLE} resetKey={0} onChange={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    caretIn(box, "Hi Mei,");
    expect(screen.queryByRole("button", { name: "Row below" }), "outside a table").toBeNull();
    caretIn(box, "Dana Lim");
    const button = screen.getByRole("button", { name: "Row below" });
    expect(button.getAttribute("data-tip")).toBe("Row below");
    expect(button.querySelector("svg")).toBeTruthy();
    caretIn(box, "Hi Mei,");
    expect(screen.queryByRole("button", { name: "Row below" })).toBeNull();
  });

  it("shows the table's tools together as icons with tips on a toolbar of words too, none in a message that cannot be changed", () => {
    const { unmount } = render(<RichEditor html={TABLE} resetKey={0} onChange={vi.fn()} />);
    caretIn(screen.getByRole("textbox", { name: "Message" }), "Dana Lim");
    const tools = screen.getByRole("group", { name: "Table" }).querySelectorAll("button");
    expect([...tools].map((b) => b.getAttribute("aria-label"))).toEqual(["Row above", "Row below", "Delete row", "Column left", "Column right", "Delete column", "Table colours", "Delete table"]);
    for (const tool of tools) {
      expect(tool.getAttribute("data-tip")).toBe(tool.getAttribute("aria-label"));
      expect(tool.querySelector("svg")).toBeTruthy();
    }
    unmount();
    render(<RichEditor readOnly html={TABLE} resetKey={0} onChange={vi.fn()} />);
    caretIn(screen.getByRole("textbox", { name: "Message" }), "Dana Lim");
    expect(screen.queryByRole("button", { name: "Row below" })).toBeNull();
  });

  it("puts an empty row just below the caret's, its cells shaped like those above but marking nothing, the caret in its first cell", () => {
    const onChange = vi.fn();
    render(<RichEditor html={TABLE} resetKey={0} onChange={onChange} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    caretIn(box, "1 month", 2);
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));

    const rows = box.querySelectorAll<HTMLTableRowElement>("tbody tr");
    expect(rowTexts(box)).toEqual(["Dana Lim", "", "Arif Rahman"]);
    const above = rows[0] as HTMLTableRowElement, added = rows[1] as HTMLTableRowElement;
    expect(added.cells).toHaveLength(above.cells.length);
    expect(added.hasAttribute("data-candidate-id"), "no candidate's row").toBe(false);
    [...added.cells].forEach((cell, i) => {
      const over = above.cells[i] as HTMLTableCellElement;
      expect(cell.tagName).toBe("TD");
      expect(cell.getAttribute("style"), "its lines, padding and alignment").toBe(over.getAttribute("style"));
      expect(cell.getAttribute("width")).toBe(over.getAttribute("width"));
      expect(cell.innerHTML, "empty, a line to put the caret in").toBe("<br>");
    });
    expect(added.cells[0]?.getAttribute("width"), "the column's width as resized").toBe("150");
    expect(added.querySelector("[data-field], [data-missing-detail], [data-candidate-id], [title]")).toBeNull();
    expect(caretCell()).toBe(added.cells[0]);
    expect(onChange).toHaveBeenLastCalledWith(box.innerHTML);
  });

  it("puts a body row of plain cells below the header row, at the top of the table's body", () => {
    render(<RichEditor html={TABLE} resetKey={0} onChange={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    caretIn(box, "Notice period");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    expect(box.querySelectorAll("thead tr")).toHaveLength(1);
    const added = box.querySelector("tbody tr") as HTMLTableRowElement;
    expect(rowTexts(box)).toEqual(["", "Dana Lim", "Arif Rahman"]);
    expect([...added.cells].map((c) => c.tagName)).toEqual(["TD", "TD", "TD"]);
    expect(added.cells[0]?.getAttribute("style"), "the header's shading stays in the header").not.toContain("background");
    expect(added.cells[0]?.getAttribute("style")).toContain("border: 1px solid");
    expect(caretCell()).toBe(added.cells[0]);
  });

  it("is one step Ctrl+Z takes back", () => {
    const onChange = vi.fn();
    render(<RichEditor html={TABLE} resetKey={0} onChange={onChange} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    const before = box.innerHTML;
    caretIn(box, "Arif Rahman");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    expect(box.querySelectorAll("tbody tr")).toHaveLength(3);
    fireEvent.keyDown(box, { key: "z", ctrlKey: true });
    expect(box.innerHTML).toBe(before);
    expect(onChange).toHaveBeenLastCalledWith(before);
  });
});

describe("Tab in a table in the message (1.246.0)", () => {
  it("goes to the next cell, Shift+Tab to the one before, and stays in the first", () => {
    render(<RichEditor html={TABLE} resetKey={0} onChange={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    caretIn(box, "Dana Lim");
    expect(fireEvent.keyDown(box, { key: "Tab" }), "the focus stays in the message").toBe(false);
    expect(caretCell()?.textContent).toBe("1 month");
    fireEvent.keyDown(box, { key: "Tab" });
    expect(caretCell()?.textContent, "the Remark cell, empty").toBe("");
    fireEvent.keyDown(box, { key: "Tab" });
    expect(caretCell()?.textContent, "on to the next row").toBe("Arif Rahman");
    fireEvent.keyDown(box, { key: "Tab", shiftKey: true });
    fireEvent.keyDown(box, { key: "Tab", shiftKey: true });
    expect(caretCell()?.textContent).toBe("1 month");
    caretIn(box, "Candidate");
    expect(fireEvent.keyDown(box, { key: "Tab", shiftKey: true })).toBe(false);
    expect(caretCell()?.textContent).toBe("Candidate");
    expect(box.querySelectorAll("tr")).toHaveLength(3);
  });

  it("adds a row below the table's last and goes into it, one step to undo", () => {
    const onChange = vi.fn();
    render(<RichEditor html={TABLE} resetKey={0} onChange={onChange} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    const before = box.innerHTML;
    caretIn(box, "Arif Rahman");
    fireEvent.keyDown(box, { key: "Tab" });
    fireEvent.keyDown(box, { key: "Tab" });
    expect(box.querySelectorAll("tbody tr"), "moving between cells adds nothing").toHaveLength(2);
    fireEvent.keyDown(box, { key: "Tab" });
    expect(rowTexts(box)).toEqual(["Dana Lim", "Arif Rahman", ""]);
    expect(caretCell()).toBe(box.querySelectorAll("tbody tr")[2]?.querySelector("td"));
    expect(onChange).toHaveBeenLastCalledWith(box.innerHTML);
    fireEvent.keyDown(box, { key: "Tab", shiftKey: true });
    expect(box.querySelectorAll("tbody tr"), "Shift+Tab adds nothing").toHaveLength(3);
    fireEvent.keyDown(box, { key: "z", ctrlKey: true });
    expect(box.innerHTML).toBe(before);
  });

  it("does as before outside a table: the browser's own Tab", () => {
    render(<RichEditor html={TABLE} resetKey={0} onChange={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    caretIn(box, "Hi Mei,");
    expect(fireEvent.keyDown(box, { key: "Tab" })).toBe(true);
    caretIn(box, "Dana Lim");
    expect(fireEvent.keyDown(box, { key: "Tab", ctrlKey: true }), "Ctrl+Tab is the browser's").toBe(true);
  });
});

describe("a row added in the candidates table when the chosen candidates change (1.246.0)", () => {
  const props = { html: TABLE, resetKey: 0, onChange: vi.fn() };
  const added = (box: HTMLElement, text: string) => {
    caretIn(box, "Dana Lim");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    const cell = box.querySelectorAll("tbody tr")[1]?.querySelector("td");
    if (cell) cell.textContent = text;
    fireEvent.input(box);
  };

  it("stays where it is while the candidates swap places", () => {
    const { rerender } = render(<RichEditor {...props} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    added(box, "Also open to contract roles");
    rerender(<RichEditor {...props} inserting={{ id: 1, html: "", managed: true, removeIds: [], order: [people[1]?.id ?? "", people[0]?.id ?? ""] }} />);
    expect(rowTexts(box)).toEqual(["Arif Rahman", "Also open to contract roles", "Dana Lim"]);
  });

  it("is not taken off with a candidate, and keeps the table while it has writing", () => {
    const { rerender } = render(<RichEditor {...props} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    added(box, "Mei Tan (referred)");
    const ids = people.map((p) => p.id ?? "");
    rerender(<RichEditor {...props} inserting={{ id: 1, html: "", managed: true, removeIds: [ids[0] ?? ""], order: [ids[1] ?? ""] }} />);
    expect(rowTexts(box)).toEqual(["Mei Tan (referred)", "Arif Rahman"]);
    rerender(<RichEditor {...props} inserting={{ id: 2, html: "", managed: true, removeIds: [ids[1] ?? ""], order: [] }} />);
    expect(rowTexts(box), "the writer's own row and the table it is in").toEqual(["Mei Tan (referred)"]);
  });

  it("goes with the table once every candidate is taken off if nothing was written in it", () => {
    const { rerender } = render(<RichEditor {...props} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    added(box, "");
    rerender(<RichEditor {...props} inserting={{ id: 1, html: "", managed: true, removeIds: people.map((p) => p.id ?? ""), order: [] }} />);
    expect(box.querySelector("table")).toBeNull();
    expect(box.textContent).toBe("Hi Mei,");
  });
});

describe("candidates written as blocks when the chosen candidates change", () => {
  it("swap places and are numbered again, the empty line after them staying after them", () => {
    const html = `<div data-candidate-summary="true"><p data-candidate-id="a"><b>1. Dana Lim</b></p><p data-candidate-id="b"><b>2. Arif Rahman</b></p><p><br></p></div>`;
    const props = { html, resetKey: 0, onChange: vi.fn() };
    const { rerender } = render(<RichEditor {...props} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    rerender(<RichEditor {...props} inserting={{ id: 1, html: "", managed: true, removeIds: [], order: ["b", "a"] }} />);
    expect([...box.querySelectorAll("[data-candidate-summary] > p")].map((p) => p.textContent)).toEqual(["1. Arif Rahman", "2. Dana Lim", ""]);
  });
});

describe("adding a row in a pasted table with a cell across rows", () => {
  it("goes below the rows that cell reaches, not inside it", () => {
    const html = `<table><tbody><tr><td rowspan="2">Dana Lim</td><td>Audit</td></tr><tr><td>Tax</td></tr><tr><td>Arif Rahman</td><td>Audit</td></tr></tbody></table>`;
    render(<RichEditor html={html} resetKey={0} onChange={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    caretIn(box, "Dana Lim");
    fireEvent.click(screen.getByRole("button", { name: "Row below" }));
    expect([...box.querySelectorAll("tr")].map((r) => r.textContent)).toEqual(["Dana LimAudit", "Tax", "", "Arif RahmanAudit"]);
    expect(box.querySelectorAll("tr")[2]?.querySelector("[rowspan]"), "the new cells across one row each").toBeNull();
  });
});

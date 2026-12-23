import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RichEditor } from "./RichEditor";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
// jsdom draws nothing and has no pointer capture: each cell is 100px wide (or
// the width set on it, plus padding), one after another.
beforeEach(() => {
  Object.assign(HTMLElement.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: () => true });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const left = this instanceof HTMLTableCellElement ? this.cellIndex * 100 : 0;
    const set = parseFloat(this.style.width);
    const width = Number.isNaN(set) ? 100 : set + 10;
    return { left, right: left + width, width, top: 0, bottom: 20, height: 20, x: left, y: 0, toJSON: () => ({}) };
  });
});

// Padded 5px either side: a 100px cell is 90px inside.
const PAD = 'style="padding:0 5px"';
const TABLE = `<table style="border-collapse:collapse"><thead><tr><th ${PAD}>Candidate</th><th ${PAD}>Notice period</th><th ${PAD}>Remark</th></tr></thead>`
  + `<tbody><tr><td ${PAD}>Nurul Huda</td><td ${PAD}>Immediate</td><td style="padding:0 5px;min-width:140px">Great attitude</td></tr></tbody></table>`;

// Resizing a table's columns in the message, as in Outlook (1.141.0).
describe("resizing a table's column in the message", () => {
  it("widens the column whose right edge is dragged, in every row, and says the message changed", () => {
    const onChange = vi.fn();
    render(<RichEditor compact html={TABLE} resetKey={0} onChange={onChange} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    const notice = screen.getByText("Notice period");
    fireEvent.pointerMove(notice, { clientX: 150 });
    expect(box.classList.contains("col-edge"), "inside the cell: no resizing").toBe(false);
    fireEvent.pointerMove(notice, { clientX: 198 });
    expect(box.classList.contains("col-edge"), "at its right edge").toBe(true);

    fireEvent.pointerDown(notice, { clientX: 198, button: 0, pointerId: 1 });
    fireEvent.pointerMove(box, { clientX: 258, pointerId: 1 });
    fireEvent.pointerUp(box, { clientX: 258, pointerId: 1 });
    expect(notice.getAttribute("style")).toContain("width: 150px");
    expect(screen.getByText("Immediate").getAttribute("width"), "Outlook's width too").toBe("150");
    expect(screen.getByText("Nurul Huda").getAttribute("width"), "the others keep the width they are shown at, as Outlook does").toBe("90");
    expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining('width="150"'));
  });

  it("resizes the column before when dragged from just inside the next one, and narrows it", () => {
    render(<RichEditor compact html={TABLE} resetKey={0} onChange={vi.fn()} />);
    const remark = screen.getByText("Great attitude");
    fireEvent.pointerDown(screen.getByText("Remark"), { clientX: 250, button: 0, pointerId: 1 }); // in the middle: a click, no drag
    fireEvent.pointerMove(remark, { clientX: 280, pointerId: 1 });
    fireEvent.pointerUp(remark, { pointerId: 1 });
    expect(screen.getByText("Remark").getAttribute("width"), "no drag: nothing set").toBeNull();
    // Notice period ends at 200, where Remark starts: just inside Remark is Notice period's edge.
    fireEvent.pointerDown(screen.getByText("Remark"), { clientX: 203, button: 0, pointerId: 1 });
    fireEvent.pointerMove(remark, { clientX: 153, pointerId: 1 });
    fireEvent.pointerUp(remark, { pointerId: 1 });
    expect(screen.getByText("Immediate").getAttribute("width")).toBe("40");
    expect(remark.getAttribute("width"), "Remark at the width it is shown at").toBe("90");
    expect(remark.getAttribute("style"), "its least width gives way to it").not.toContain("min-width");
  });

  it("takes over the widths a quoted table from Excel or Google Sheets says beside its rows, which outweigh a cell's (1.253.17)", () => {
    const quoted = TABLE.replace("<thead>", `<colgroup><col width="170"><col width="100"><col width="230"></colgroup><thead>`);
    const onChange = vi.fn();
    const box = render(<RichEditor compact html={quoted} resetKey={0} onChange={onChange} />).getByRole("textbox", { name: "Message" });
    const notice = screen.getByText("Notice period");
    fireEvent.pointerMove(notice, { clientX: 150 });
    expect(box.querySelectorAll("col"), "kept until a column is resized").toHaveLength(3);
    fireEvent.pointerDown(notice, { clientX: 198, button: 0, pointerId: 1 });
    fireEvent.pointerMove(box, { clientX: 158, pointerId: 1 });
    fireEvent.pointerUp(box, { clientX: 158, pointerId: 1 });
    expect(box.querySelector("colgroup, col")).toBeNull();
    expect(notice.getAttribute("width")).toBe("50");
    expect(screen.getByText("Nurul Huda").getAttribute("width")).toBe("90");
    expect(onChange).toHaveBeenLastCalledWith(expect.not.stringContaining("<col"));
  });

  it("does nothing in a message that cannot be changed", () => {
    render(<RichEditor compact readOnly html={TABLE} resetKey={0} onChange={vi.fn()} />);
    const notice = screen.getByText("Notice period");
    fireEvent.pointerDown(notice, { clientX: 198, button: 0, pointerId: 1 });
    fireEvent.pointerMove(notice, { clientX: 258, pointerId: 1 });
    expect(notice.getAttribute("width")).toBeNull();
  });

  it("leaves a table with merged cells (one pasted) as it is: its columns are not in the same place in every row", () => {
    const merged = TABLE.replace("<th ${PAD}>Candidate</th><th ${PAD}>Notice period</th>".replace("${PAD}", PAD).replace("${PAD}", PAD),
      `<th ${PAD} colspan="2">Candidate and notice period</th>`);
    const box = render(<RichEditor compact html={merged} resetKey={0} onChange={vi.fn()} />).getByRole("textbox", { name: "Message" });
    const immediate = screen.getByText("Immediate");
    fireEvent.pointerMove(immediate, { clientX: 198 });
    expect(box.classList.contains("col-edge")).toBe(false);
    fireEvent.pointerDown(immediate, { clientX: 198, button: 0, pointerId: 1 });
    fireEvent.pointerMove(box, { clientX: 258, pointerId: 1 });
    fireEvent.pointerUp(box, { pointerId: 1 });
    expect(box.querySelector("[width]")).toBeNull();
  });

  it("drags a column of a table as wide as the message, and changes nothing on a mere click at an edge (1.262.0)", () => {
    const wide = TABLE.replace('<table style="', '<table width="100%" style="width:100%;');
    const onChange = vi.fn();
    const box = render(<RichEditor compact html={wide} resetKey={0} onChange={onChange} />).getByRole("textbox", { name: "Message" });
    const before = box.innerHTML, notice = screen.getByText("Notice period");
    fireEvent.pointerDown(notice, { clientX: 198, button: 0, pointerId: 1 });
    fireEvent.pointerUp(box, { clientX: 198, pointerId: 1 });
    expect(box.innerHTML).toBe(before);
    fireEvent.pointerDown(notice, { clientX: 198, button: 0, pointerId: 1 });
    fireEvent.pointerMove(box, { clientX: 158, pointerId: 1 });
    fireEvent.pointerUp(box, { clientX: 158, pointerId: 1 });
    expect(notice.getAttribute("width")).toBe("50");
    expect([box.querySelector("table")?.getAttribute("width"), box.querySelector("table")?.style.width], "as wide as its columns now").toEqual([null, ""]);
  });
});

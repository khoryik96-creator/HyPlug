import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RichEditor } from "./RichEditor";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
// jsdom draws nothing and has no pointer capture: each cell is 100px wide, one after another.
beforeEach(() => {
  Object.assign(HTMLElement.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: () => true });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const left = this instanceof HTMLTableCellElement ? this.cellIndex * 100 : 0;
    return { left, right: left + 100, width: 100, top: 0, bottom: 20, height: 20, x: left, y: 0, toJSON: () => ({}) };
  });
});

// Padded 5px either side: a 100px cell is 90px inside.
const PAD = 'style="padding:0 5px"';
const TABLE = `<table style="border-collapse:collapse"><thead><tr><th>Candidate</th><th ${PAD}>Notice period</th><th ${PAD}>Remark</th></tr></thead>`
  + `<tbody><tr><td>Nurul Huda</td><td ${PAD}>Immediate</td><td style="padding:0 5px;min-width:140px">Great attitude</td></tr></tbody></table>`;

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
    expect(screen.getByText("Candidate").getAttribute("width"), "the other columns are left as they were").toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining('width="150"'));
  });

  it("resizes the column before when dragged from just inside the next one, and narrows it", () => {
    render(<RichEditor compact html={TABLE} resetKey={0} onChange={vi.fn()} />);
    const remark = screen.getByText("Great attitude");
    fireEvent.pointerDown(screen.getByText("Remark"), { clientX: 250, button: 0, pointerId: 1 }); // in the middle: a click, no drag
    fireEvent.pointerMove(remark, { clientX: 280, pointerId: 1 });
    fireEvent.pointerUp(remark, { pointerId: 1 });
    expect(screen.getByText("Remark").getAttribute("width")).toBeNull();
    // Notice period ends at 200, where Remark starts: just inside Remark is Notice period's edge.
    fireEvent.pointerDown(screen.getByText("Remark"), { clientX: 203, button: 0, pointerId: 1 });
    fireEvent.pointerMove(remark, { clientX: 153, pointerId: 1 });
    fireEvent.pointerUp(remark, { pointerId: 1 });
    expect(screen.getByText("Immediate").getAttribute("width")).toBe("40");
    expect(remark.getAttribute("style"), "Remark keeps its own").toContain("min-width");
  });

  it("does nothing in a message that cannot be changed", () => {
    render(<RichEditor compact readOnly html={TABLE} resetKey={0} onChange={vi.fn()} />);
    const notice = screen.getByText("Notice period");
    fireEvent.pointerDown(notice, { clientX: 198, button: 0, pointerId: 1 });
    fireEvent.pointerMove(notice, { clientX: 258, pointerId: 1 });
    expect(notice.getAttribute("width")).toBeNull();
  });
});

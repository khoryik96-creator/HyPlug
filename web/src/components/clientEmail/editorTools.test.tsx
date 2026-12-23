import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RichEditor } from "./RichEditor";
import { caretCell, caretIn, TABLE } from "./tableRowsTestKit";

afterEach(() => { cleanup(); });

const click = (name: string) => { fireEvent.click(screen.getByRole("button", { name })); };
const undo = (box: HTMLElement) => { fireEvent.keyDown(box, { key: "z", ctrlKey: true }); };
const redo = (box: HTMLElement) => { fireEvent.keyDown(box, { key: "y", ctrlKey: true }); };
const editor = (html: string, more = {}) => {
  const onChange = vi.fn();
  render(<RichEditor compact html={html} resetKey={0} onChange={onChange} {...more} />);
  return { box: screen.getByRole("textbox", { name: "Message" }), onChange };
};

describe("Line spacing on the message's toolbar (1.260.0)", () => {
  it("ticks the present spacing, sets another as one step to undo and redo, and goes with the arrow keys", () => {
    const { box, onChange } = editor('<p>Hi Mei,</p><p style="line-height: 1.8;">Dana Lim</p>');
    const before = box.innerHTML;
    caretIn(box, "Dana Lim");
    click("Line spacing");
    const menu = screen.getByRole("menu", { name: "Line spacing" });
    expect(within(menu).getAllByRole("menuitemradio").map((i) => i.textContent)).toEqual(["1.0", "1.15", "1.5", "2.0", "2.5", "3.0"]);
    expect(within(menu).getByRole("menuitemradio", { checked: true }).textContent).toBe("1.5");
    expect(document.activeElement?.textContent, "the present one has the focus").toBe("1.5");
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("2.0");
    fireEvent.click(document.activeElement as Element);
    expect(screen.queryByRole("menu")).toBeNull();
    expect((box.children[1] as HTMLElement).style.lineHeight).toBe("2.4");
    expect(onChange).toHaveBeenLastCalledWith(box.innerHTML);
    const after = box.innerHTML;
    undo(box);
    expect(box.innerHTML).toBe(before);
    redo(box);
    expect(box.innerHTML).toBe(after);
  });

  it("spaces the line after a list as its items, one step to undo, and leaves Enter elsewhere to the browser", () => {
    const { box, onChange } = editor('<ul><li style="line-height: 2.4;">Dana Lim</li><li style="line-height: 2.4;"><br></li></ul>');
    const before = box.innerHTML, exec = vi.fn(() => { box.querySelector("li:last-child")?.remove(); box.insertAdjacentHTML("beforeend", "<div><br></div>"); return true; });
    Object.defineProperty(document, "execCommand", { value: exec, configurable: true });
    try {
      caretIn(box, "Dana Lim");
      expect(fireEvent.keyDown(box, { key: "Enter" }), "the browser's own").toBe(true);
      window.getSelection()?.collapse(box.querySelector("li:last-child"), 0);
      expect(fireEvent.keyDown(box, { key: "Enter", shiftKey: true })).toBe(true);
      expect(fireEvent.keyDown(box, { key: "Enter" })).toBe(false);
      expect(exec).toHaveBeenCalledExactlyOnceWith("insertParagraph", false, undefined);
      expect(box.innerHTML).toBe('<ul><li style="line-height: 2.4;">Dana Lim</li></ul><div style="line-height: 2.4;"><br></div>');
      expect(onChange).toHaveBeenLastCalledWith(box.innerHTML);
      undo(box);
      expect(box.innerHTML).toBe(before);
    } finally {
      Reflect.deleteProperty(document, "execCommand");
    }
  });

  it("offers to take away a space there is and to add one there is not", () => {
    const { box } = editor("<p>Hi Mei,</p><p>Dana Lim</p>");
    caretIn(box, "Hi Mei,");
    click("Line spacing");
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove space after paragraph" }));
    expect((box.children[0] as HTMLElement).style.marginBottom).toBe("0px");
    click("Line spacing");
    fireEvent.click(screen.getByRole("menuitem", { name: "Add space after paragraph" }));
    expect((box.children[0] as HTMLElement).style.marginBottom).toBe("12pt");
  });

  it("closes on Escape alone, not the window the email is in, back to its button", () => {
    const { box } = editor("<p>Hi Mei,</p>");
    const window = vi.fn();
    document.addEventListener("keydown", window);
    caretIn(box, "Hi Mei,");
    click("Line spacing");
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(window).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Line spacing" }));
    document.removeEventListener("keydown", window);
  });
});

describe("a message nothing was clicked in (1.260.0)", () => {
  const message = "<p>Dear Dana,</p><p>Thank you.</p><p>Farah Aziz</p>", heights = (box: HTMLElement) => [...box.querySelectorAll("p")].map((p) => p.style.lineHeight);

  it("takes every choice for the whole message, not only the first, the focus back on the button", () => {
    const { box } = editor(message);
    click("Line spacing");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "1.5" }));
    expect(heights(box)).toEqual(["1.8", "1.8", "1.8"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Line spacing" }));
    click("Line spacing");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "2.0" }));
    expect(heights(box)).toEqual(["2.4", "2.4", "2.4"]);
    click("Line spacing");
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove space after paragraph" }));
    expect([...box.querySelectorAll("p")].map((p) => p.style.marginBottom)).toEqual(["0px", "0px", "0px"]);
  });

  it("is one again when another message is put in: the place clicked in the one before is not a place in it", () => {
    const props = { compact: true, onChange: vi.fn() };
    const { rerender } = render(<RichEditor {...props} html="<p>Hi</p>" resetKey={0} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    caretIn(box, "Hi");
    rerender(<RichEditor {...props} html={message} resetKey={1} />);
    fireEvent(document, new Event("selectionchange"));
    click("Line spacing");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "1.5" }));
    expect(heights(box)).toEqual(["1.8", "1.8", "1.8"]);
    click("Insert table");
    fireEvent.click(screen.getByRole("button", { name: "2 columns, 2 rows" }));
    expect(box.querySelector("table")?.previousElementSibling?.textContent, "at the end, as in any message not clicked in").toBe("Farah Aziz");
  });
});

describe("Insert table on the message's toolbar (1.260.0)", () => {
  it("picks columns and rows on the grid with the arrow keys, one step to undo, the caret in the first cell", () => {
    const { box } = editor("<p>Hi Mei,</p><p><br></p>");
    const before = box.innerHTML;
    caretIn(box, "Hi Mei,", 7);
    click("Insert table");
    expect(screen.getByText("3 x 3 table")).toBeTruthy();
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowRight" });
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowUp" });
    expect(screen.getByText("4 x 2 table")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("4 columns, 2 rows");
    fireEvent.click(document.activeElement as Element);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect([...box.querySelectorAll("tr")].map((r) => r.cells.length)).toEqual([4, 4]);
    expect(caretCell()).toBe(box.querySelector("th"));
    expect(screen.getByRole("group", { name: "Table" }), "its tools show").toBeTruthy();
    undo(box);
    expect(box.innerHTML).toBe(before);
  });

  it("takes the numbers written for a bigger one, no more than 12 columns and 50 rows, without a heading when unticked", () => {
    const { box } = editor("<p>Hi Mei,</p>");
    caretIn(box, "Hi Mei,", 7);
    click("Insert table");
    fireEvent.change(screen.getByLabelText("Columns"), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Rows"), { target: { value: "60" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "First row is a heading" }));
    fireEvent.keyDown(screen.getByLabelText("Rows"), { key: "Enter" });
    expect(box.querySelectorAll("tr")).toHaveLength(50);
    expect(box.querySelector("tr")?.cells).toHaveLength(12);
    expect(box.querySelector("th")).toBeNull();
  });
});

describe("the tools of a table in the message (1.260.0)", () => {
  it("adds and deletes columns, colours and takes out the table, one step to undo each", () => {
    const { box } = editor(TABLE);
    const start = box.innerHTML;
    const cells = () => box.querySelector("tbody tr")?.children.length;
    caretIn(box, "Dana Lim");
    click("Column right");
    expect(cells()).toBe(4);
    undo(box);
    expect(box.innerHTML).toBe(start);
    caretIn(box, "Dana Lim");
    click("Table colours");
    fireEvent.click(screen.getByRole("menuitem", { name: "Cell shading: Green" }));
    const shaded = () => [...box.querySelectorAll<HTMLElement>("td")].filter((c) => c.style.backgroundColor).map((c) => c.textContent);
    expect(shaded(), "the caret's cell alone").toEqual(["Dana Lim"]);
    click("Table colours");
    fireEvent.click(screen.getByRole("menuitem", { name: "Table lines: Black" }));
    expect([...box.querySelectorAll<HTMLElement>("td, th")].every((c) => c.style.borderTopColor === "rgb(0, 0, 0)" && c.style.borderTopWidth === "1px")).toBe(true);
    click("Table colours");
    fireEvent.click(screen.getByRole("menuitem", { name: "Cell shading: No shading" }));
    expect(shaded()).toEqual([]);
    click("Delete table");
    expect(box.querySelector("table")).toBeNull();
    expect(screen.queryByRole("group", { name: "Table" })).toBeNull();
    undo(box);
    expect(box.querySelector("table")).toBeTruthy();
  });

  it("keeps the room of its tools in a message with a table, the same in every row, so the message never moves under the mouse", () => {
    const { box } = editor(TABLE);
    const group = () => box.closest(".rich")?.querySelector<HTMLElement>(".table-tools"), tools = () => group()?.querySelectorAll("button").length;
    expect(group()?.style.visibility, "nothing clicked yet: not seen, its room kept").toBe("hidden");
    expect(tools()).toBe(8);
    caretIn(box, "Notice period");
    expect([group()?.style.visibility, tools()]).toEqual(["", 8]);
    caretIn(box, "Dana Lim");
    expect([group()?.style.visibility, tools()]).toEqual(["", 8]);
    caretIn(box, "Hi Mei,");
    expect([group()?.style.visibility, tools()]).toEqual(["hidden", 8]);
  });

  it("changes nothing in a message that is read only, not even one that becomes so with a menu open", () => {
    const props = { compact: true, html: TABLE, resetKey: 0, onChange: vi.fn() };
    const { rerender } = render(<RichEditor {...props} />);
    const box = screen.getByRole("textbox", { name: "Message" }), before = box.innerHTML;
    caretIn(box, "Dana Lim");
    click("Line spacing");
    rerender(<RichEditor {...props} readOnly />);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("group", { name: "Table" })).toBeNull();
    for (const name of ["Line spacing", "Insert table"]) expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled, name).toBe(true);
    expect(box.innerHTML).toBe(before);
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it("offers no tables where none are kept", () => {
    const { box } = editor(TABLE, { tables: false });
    caretIn(box, "Dana Lim");
    expect(screen.queryByRole("button", { name: "Insert table" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Table" })).toBeNull();
    expect(screen.getByRole("button", { name: "Line spacing" })).toBeTruthy();
  });
});

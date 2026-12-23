// Pictures while they are uploaded: undone, typed past and redone, each is
// shown and as wide as it was, and none is left without its id (1.254.6).
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as pictures from "./pictures";
import { RichEditor } from "./RichEditor";

const ID = "ebn_01jdx3p4q5r6s7t8v9w0x1y2z3";
const PNG = "data:image/png;base64,iVBORw0KGgo=";

describe("a picture on its way", () => {
  let arrived: (id: string) => void = () => undefined;
  let refused: (why: Error) => void = () => undefined;
  const onChange = vi.fn();
  beforeEach(() => {
    onChange.mockReset();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:picture", revokeObjectURL: () => undefined }));
    vi.spyOn(pictures, "readyPicture").mockImplementation((_blob, name = "", width = 88) => Promise.resolve({ file: new File(["x"], `${name}.png`, { type: "image/png" }), width }));
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const start = () => {
    render(<RichEditor html="<div>Dana Lim</div>" resetKey={0} onChange={onChange} onPicture={() => new Promise((ok, no) => { arrived = ok; refused = no; })} />);
    return screen.getByRole("textbox", { name: "Message" });
  };
  const paste = (box: HTMLElement, html: string) => { fireEvent.paste(box, { clipboardData: { files: [], getData: (t: string) => (t === "text/html" ? html : "") } }); };
  const ready = async (box: HTMLElement) => { await waitFor(() => { expect(box.querySelector("img")?.getAttribute("width")).toBeTruthy(); }); };
  const undo = (box: HTMLElement) => { fireEvent.keyDown(box, { key: "z", ctrlKey: true }); };
  const redo = (box: HTMLElement) => { fireEvent.keyDown(box, { key: "y", ctrlKey: true }); };
  const type = (box: HTMLElement, words: string) => { box.append(words); fireEvent.input(box); };
  const look = (box: HTMLElement) => [...box.querySelectorAll("img")].map((i) => [i.dataset.bannerId ?? "adding", i.getAttribute("src"), i.getAttribute("width"), i.alt]);

  it("is itself, shown and as wide, in every step gone back to after its upload ends", async () => {
    const box = start();
    paste(box, `<p><img src="${PNG}" alt="Northwind logo"></p>`); // its width known only once it is read
    await ready(box);
    type(box, " and more");
    await act(async () => { arrived(ID); await Promise.resolve(); });
    const whole = [[ID, "blob:picture", "88", "Northwind logo"]];
    await waitFor(() => { expect(look(box)).toEqual(whole); });
    undo(box);
    expect(box.textContent).toBe("Dana Lim");
    expect(look(box), "the words typed after it undone").toEqual(whole);
    expect(onChange).toHaveBeenLastCalledWith(box.innerHTML);
    fireEvent.blur(box); // leaving the message is no step of its own: redo still works
    undo(box);
    expect(look(box)).toEqual([]);
    redo(box);
    expect(look(box)).toEqual(whole);
    redo(box);
    expect(box.textContent).toBe("Dana Lim and more");
  });

  it("undone and redone while it is uploaded, is shown at once and saved as wide", async () => {
    const box = start();
    paste(box, `<p><img src="${PNG}" width="60" alt="Northwind logo"></p>`);
    undo(box);
    expect(look(box)).toEqual([]);
    redo(box);
    expect(look(box)).toEqual([["adding", "blob:picture", "60", ""]]);
    await waitFor(() => { expect(pictures.readyPicture).toHaveBeenCalled(); });
    await act(async () => { await Promise.resolve(); arrived(ID); await Promise.resolve(); });
    await waitFor(() => { expect(look(box)).toEqual([[ID, "blob:picture", "60", "Northwind logo"]]); });
    expect(onChange).toHaveBeenLastCalledWith(box.innerHTML);
  });

  it("that could not be added goes from the steps before, too", async () => {
    const box = start();
    paste(box, `<p><img src="${PNG}"></p>`);
    await ready(box);
    type(box, " and more");
    await act(async () => { refused(new Error("A picture can be at most 1 MB.")); await Promise.resolve(); });
    expect((await screen.findByRole("alert")).textContent).toContain("at most 1 MB");
    undo(box);
    expect(look(box)).toEqual([]);
  });

  it("that could not be copied along is said for wherever it came from", () => {
    const box = start();
    paste(box, '<p>Dana Lim</p><img src="https://mail.example/logo.png" width="96">');
    const said = screen.getByRole("alert").textContent;
    expect(said).toMatch(/^A picture could not be copied along with the text\./);
    expect(said).toMatch(/right-click the picture, choose Copy image/);
    expect(said).not.toMatch(/Outlook|Word/);
  });
});

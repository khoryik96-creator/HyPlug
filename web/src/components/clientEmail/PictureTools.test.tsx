// A picture's own link: one it shares with words or other pictures stays theirs (1.254.6).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PictureTools } from "./PictureTools";
import { RichEditor } from "./RichEditor";

afterEach(() => { cleanup(); document.body.innerHTML = ""; });

/** A message, and the picture `#it` in it. */
function shown(html: string) {
  cleanup();
  const box = document.createElement("div");
  box.innerHTML = html;
  document.body.append(box);
  const img = box.querySelector<HTMLImageElement>("#it");
  if (!img) throw new Error("no picture");
  return { box, img };
}

/** The message after the picture `#it` is given this link ("" takes it away). */
function linked(html: string, link: string): string {
  const { box, img } = shown(html);
  render(<PictureTools img={img} change={(make) => { make(); }} onDone={() => undefined} />);
  fireEvent.change(screen.getByLabelText("Link", { selector: "input" }), { target: { value: link } });
  fireEvent.click(screen.getByRole("button", { name: link ? "Set link" : "Remove link" }));
  expect(box.querySelector("#it"), "the same picture").toBe(img);
  return box.innerHTML;
}

describe("a picture's link", () => {
  const NW = '<a href="https://northwind.example/">';

  it("taken away, stays on the words beside it", () => {
    expect(linked(`<p>${NW}<img id="it"> Northwind Trading</a></p>`, "")).toBe(`<p><img id="it">${NW} Northwind Trading</a></p>`);
    expect(linked(`<p>${NW}Visit <b>us <img id="it"> at</b> Northwind</a></p>`, ""))
      .toBe(`<p>${NW}Visit <b>us </b></a><b><img id="it"></b>${NW}<b> at</b> Northwind</a></p>`);
  });

  it("changed, stays as it was on the other pictures", () => {
    expect(linked(`<p>${NW}<img id="a"> <img id="it"> <img id="b"></a></p>`, "https://jobs.example/"))
      .toBe(`<p>${NW}<img id="a"> </a><a href="https://jobs.example/"><img id="it"></a>${NW} <img id="b"></a></p>`);
  });

  it("of a picture alone in it is changed, taken away, or put on one without", () => {
    expect(linked(`<p>${NW}<img id="it"></a></p>`, "https://jobs.example/")).toBe('<p><a href="https://jobs.example/"><img id="it"></a></p>');
    expect(linked(`<p>${NW}<img id="it"> <br></a></p>`, "")).toBe('<p><img id="it"> <br></p>');
    expect(linked('<p>Dana <img id="it"></p>', "https://jobs.example/")).toBe('<p>Dana <a href="https://jobs.example/"><img id="it"></a></p>');
  });

  it("goes with the picture taken out, but stays on the words beside it", () => {
    const without = (html: string) => {
      const { box, img } = shown(html);
      render(<PictureTools img={img} change={(make) => { make(); }} onDone={() => undefined} />);
      fireEvent.click(screen.getByRole("button", { name: "Remove picture" }));
      return box.innerHTML;
    };
    expect(without(`<p>${NW}<span><img id="it"> Northwind Trading</span></a></p>`)).toBe(`<p>${NW}<span> Northwind Trading</span></a></p>`); // as Word writes a link
    expect(without(`<p>${NW}<img id="a"><img id="it"></a></p>`)).toBe(`<p>${NW}<img id="a"></a></p>`);
    expect(without(`<p>Dana ${NW}<span><img id="it"></span></a></p>`)).toBe("<p>Dana </p>");
  });
});

describe("a picture clicked", () => {
  it.each(["Backspace", "Delete"])("goes with %s, and Undo brings it back; the words beside it stay", (key) => {
    render(<RichEditor html={'<div>Dana Lim<a href="https://northwind.example/"><img data-banner-id="ebn_01jdx3p4q5r6s7t8v9w0x1y2z3" src="blob:logo"> Northwind</a></div>'} resetKey={0}
      onChange={() => undefined} onPicture={() => Promise.resolve("")} />);
    const box = screen.getByRole("textbox", { name: "Message" }), img = box.querySelector("img");
    if (!img) throw new Error("no picture");
    fireEvent.click(img);
    expect(fireEvent.keyDown(box, { key }), "not left to the browser, which takes the letter before it").toBe(false);
    expect(box.innerHTML).toBe('<div>Dana Lim<a href="https://northwind.example/"> Northwind</a></div>');
    fireEvent.keyDown(box, { key: "z", ctrlKey: true });
    expect(box.querySelectorAll("a > img")).toHaveLength(1);
    expect(fireEvent.keyDown(box, { key }), "with the cursor in the words, the browser's own").toBe(true);
  });
});

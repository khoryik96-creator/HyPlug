import { afterEach, describe, expect, it } from "vitest";

import { hasSpace, lineSpacingAt, setLineSpacing, setSpace } from "./lineSpacing";

let box: HTMLElement;
function message(html: string): HTMLElement {
  box = document.createElement("div");
  box.innerHTML = html;
  document.body.append(box);
  return box;
}
afterEach(() => { box.remove(); });

const words = (text: string) => {
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.textContent?.includes(text)) return n as Text;
  throw new Error(`no "${text}"`);
};
/** From somewhere in `from` to somewhere in `to` (the caret alone without it). */
function at(from: string, to?: string): Range {
  const range = document.createRange();
  range.setStart(words(from), 1);
  if (to) range.setEnd(words(to), 1); else range.collapse(true);
  return range;
}
const all = () => { const range = document.createRange(); range.selectNodeContents(box); return range; };
const html = () => box.innerHTML.replace(/;"/g, '"').replace(/line-height: /g, "lh ");

describe("line spacing (1.262.0)", () => {
  it("is set on the caret's paragraph alone, as a plain number every mail app draws, and shows as its lines", () => {
    message("<p>Hi Mei,</p><p>Dana Lim<br>can start in <b>June</b></p>");
    setLineSpacing(box, at("can start"), 1.5);
    expect(html()).toBe('<p>Hi Mei,</p><p style="lh 1.8">Dana Lim<br>can start in <b>June</b></p>');
    expect(lineSpacingAt(box, at("June"))).toBe(1.5);
    expect(lineSpacingAt(box, at("Hi Mei"))).toBe(1);
    expect(lineSpacingAt(box, at("Hi Mei", "June")), "not the same all over").toBeNull();
    setLineSpacing(box, at("June"), 1);
    expect(html(), "single spacing is no line-height").toBe("<p>Hi Mei,</p><p>Dana Lim<br>can start in <b>June</b></p>");
  });

  it("is set on every paragraph selected: lines, list items, headings, cells and words with no element of their own", () => {
    message('Hi Mei,<br>as promised<div>One</div><ul><li>Dana</li><li>Arif</li></ul><table><tbody><tr><td>June</td><td>July</td></tr></tbody></table><p>Regards</p>');
    const back = setLineSpacing(box, at("Hi Mei", "July"), 2);
    expect(html()).toBe('<div style="lh 2.4">Hi Mei,<br>as promised</div><div style="lh 2.4">One</div><ul><li style="lh 2.4">Dana</li><li style="lh 2.4">Arif</li></ul>'
      + '<table><tbody><tr><td style="lh 2.4">June</td><td style="lh 2.4">July</td></tr></tbody></table><p>Regards</p>');
    expect(back?.toString(), "the same words stay selected").toBe("i Mei,as promisedOneDanaArifJuneJ");
  });

  it("leaves a list inside the item, and the line a selection only ends at, as they were", () => {
    message("<ul><li>Dana<ul><li>Audit</li></ul></li></ul><p>Next</p>");
    setLineSpacing(box, at("Dana"), 1.5);
    expect(html()).toBe('<ul><li style="lh 1.8">Dana<ul style="lh normal"><li>Audit</li></ul></li></ul><p>Next</p>');
    expect(lineSpacingAt(box, at("Audit"))).toBe(1);
    setLineSpacing(box, at("Audit"), 3);
    expect(lineSpacingAt(box, at("Dana"))).toBe(1.5);
    box.innerHTML = "<p>Dana</p><p>Arif</p>";
    const triple = document.createRange();
    triple.setStart(words("Dana"), 0);
    triple.setEnd(box.children[1] as Element, 0); // a triple click ends at the next paragraph's start
    setLineSpacing(box, triple, 1.5);
    expect(html()).toBe('<p style="lh 1.8">Dana</p><p>Arif</p>');
  });

  it("goes for the whole message with everything selected, or no caret in it yet, its empty last line too", () => {
    message("<p>Hi</p><div>Dana</div><div><br></div>");
    const ctrlA = document.createRange();
    ctrlA.setStart(words("Hi"), 0);
    ctrlA.setEnd(box.lastElementChild as Element, 0);
    setLineSpacing(box, ctrlA, 1.15);
    expect(html()).toBe('<p style="lh 1.38">Hi</p><div style="lh 1.38">Dana</div><div style="lh 1.38"><br></div>');
    setLineSpacing(box, null, 2.5);
    expect(lineSpacingAt(box, all())).toBe(2.5);
    box.innerHTML = "";
    const caret = setLineSpacing(box, null, 1.5);
    expect(html(), "nothing written yet: a line to write on").toBe('<div style="lh 1.8"><br></div>');
    expect(caret?.startContainer).toBe(box.firstElementChild);
  });

  it("reads and changes what Word and Outlook wrote: per cent of a line, on the words too, a fixed height, a page's own", () => {
    message('<div style="line-height:150%"><p style="line-height:115%;margin:0cm">Word</p><p>Page</p><p style="line-height:14pt">Fixed</p><p style="line-height:107%"><span style="line-height:107%;color:red">Both</span></p></div>');
    expect(lineSpacingAt(box, at("Word"))).toBe(1.15);
    expect(lineSpacingAt(box, at("Page"))).toBe(1.5);
    expect(lineSpacingAt(box, at("Fixed"))).toBeNull();
    expect(lineSpacingAt(box, at("Both"))).toBe(1.07);
    setLineSpacing(box, at("Both"), 2);
    setLineSpacing(box, at("Page"), 1);
    expect(words("Both").parentElement?.style.lineHeight, "its words' own went, or it would still show").toBe("");
    expect(words("Both").parentElement?.style.color).toBe("red");
    expect(words("Page").parentElement?.style.lineHeight, "single inside something that is not").toBe("normal");
  });

  it("works in a signature whose lines are one block", () => {
    message('<p>Hi</p><div data-signature="true">Dana Lim<br>Northwind Trading Sdn Bhd</div>');
    setLineSpacing(box, at("Northwind"), 1.5);
    expect(html()).toBe('<p>Hi</p><div data-signature="true" style="lh 1.8">Dana Lim<br>Northwind Trading Sdn Bhd</div>');
  });
});

describe("the space before and after a paragraph (1.262.0)", () => {
  it("is taken away on both sides of the gap, and put back", () => {
    message("<p>One</p><p>Two</p><p>Three</p>");
    expect(hasSpace(box, at("Two"), "after")).toBe(true);
    setSpace(box, at("Two"), "after", false);
    expect(html()).toBe('<p>One</p><p style="margin-bottom: 0px">Two</p><p style="margin-top: 0px">Three</p>');
    expect(hasSpace(box, at("Two"), "after")).toBe(false);
    expect(hasSpace(box, at("Three"), "before"), "the same gap").toBe(false);
    expect(hasSpace(box, at("Two"), "before")).toBe(true);
    setSpace(box, at("Two"), "after", true);
    expect(hasSpace(box, at("Two"), "after")).toBe(true);
    expect((box.children[1] as HTMLElement).style.marginBottom).toBe("12pt");
  });

  it("makes a line or a cell's words a paragraph, whose space Outlook on Windows draws, the selection kept", () => {
    message('<div style="line-height:1.8" align="left">One</div><div>Two</div><table><tbody><tr><td>June</td></tr></tbody></table><div data-signature="true">Dana<br>Lim</div>');
    const back = setSpace(box, at("One", "June"), "after", true);
    const space = 'margin-top: 0px; margin-bottom: 12pt';
    expect(html()).toBe(`<p style="lh 1.8; ${space}" align="left">One</p><p style="${space}">Two</p><table><tbody><tr><td><p style="${space}">June</p></td></tr></tbody></table>`
      + '<div data-signature="true">Dana<br>Lim</div>');
    expect(back?.toString()).toBe("neTwoJ");
    setSpace(box, at("Lim"), "before", true);
    expect(box.querySelector("[data-signature] > p")?.innerHTML, "the signature stays one, its words in a paragraph").toBe("Dana<br>Lim");
  });

  it("counts a list's own room, and gives a list item its own", () => {
    message("<div>Intro</div><ul><li>Dana</li><li>Arif</li></ul><div>End</div>");
    expect(hasSpace(box, at("Intro"), "after"), "the list's").toBe(true);
    expect(hasSpace(box, at("Dana"), "after")).toBe(false);
    setSpace(box, at("Arif"), "after", false);
    expect((box.querySelector("ul") as HTMLElement).style.marginBottom).toBe("0px");
    setSpace(box, at("Dana"), "after", true);
    expect(html()).toContain('<li style="margin-bottom: 12pt">Dana</li>');
  });
});

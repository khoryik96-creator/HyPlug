import { afterEach, describe, expect, it } from "vitest";

import { keepLook, leavesList } from "./listLook";

const box = document.createElement("div");
document.body.append(box);
afterEach(() => { box.innerHTML = ""; });

/** The message with everything selected, the command leaving it as Chrome does (new nodes for the words); what is left, and as a mail app reads it. */
function press(html: string, chrome: string) {
  if (html) box.innerHTML = html;
  const all = document.createRange();
  all.selectNodeContents(box);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(all);
  keepLook(box, () => {
    // As the browser's command builds it: a list may stand in a paragraph, which HTML that is read cannot say.
    box.replaceChildren(...build(chrome));
  });
  const left = box.innerHTML, read = document.createElement("div");
  read.innerHTML = left;
  expect(read.innerHTML, "a mail app reads it as it is here").toBe(left);
  return left.replace(/;"/g, '"');
}
const build = (html: string): ChildNode[] => {
  const as = document.createElement("div");
  as.innerHTML = html.replace(/<p\b/g, "<section").replace(/<\/p>/g, "</section>");
  as.querySelectorAll("section").forEach((s) => {
    const p = document.createElement("p");
    for (const { name, value } of [...s.attributes]) p.setAttribute(name, value);
    p.append(...s.childNodes);
    s.replaceWith(p);
  });
  return [...as.childNodes];
};
const LOOK = 'style="line-height: 2.4; margin-bottom: 12pt"';

describe("Bullets and a paragraph's line spacing (1.262.0)", () => {
  it("gives each list item the spacing its paragraph had, the list in no paragraph, and back again", () => {
    expect(press(`<p ${LOOK}>One</p><p style="line-height: 1.8">Two</p>`, `<p ${LOOK}><ul><li>One</li><li>Two</li></ul></p>`))
      .toBe(`<ul><li ${LOOK}>One</li><li style="line-height: 1.8">Two</li></ul>`);
    expect(press("", "One<br>Two"), "Bullets again").toBe('<p style="line-height: 2.4; margin-bottom: 12pt; margin-top: 0px">One</p><p style="line-height: 1.8">Two</p>');
  });

  it("keeps the lines beside the list in paragraphs like it, and a candidate's block marked", () => {
    expect(press(`<p ${LOOK}>One<br>Two<br>Three</p>`, `<p ${LOOK}>One<br><ul><li>Two</li></ul>Three</p>`))
      .toBe(`<p ${LOOK}>One</p><ul><li ${LOOK}>Two</li></ul><p ${LOOK}>Three</p>`);
    expect(press('<p data-candidate-id="c1" style="line-height: 1.8">Dana</p>', '<p data-candidate-id="c1" style="line-height: 1.8"><ul><li>Dana</li></ul></p>'))
      .toBe('<div data-candidate-id="c1"><ul><li style="line-height: 1.8">Dana</li></ul></div>');
  });

  it("spaces the items of a list in a line or a cell that is spaced, and one that joins a list or moves out of one inside it", () => {
    expect(press('<div style="line-height: 1.8">One</div>', '<div style="line-height: 1.8"><ul><li>One</li></ul></div>'))
      .toBe('<div style="line-height: 1.8"><ul><li style="line-height: 1.8">One</li></ul></div>');
    expect(press(`<ul><li>A</li></ul><p ${LOOK}>One</p>`, "<ul><li>A</li><li>One</li></ul>")).toBe(`<ul><li>A</li><li ${LOOK}>One</li></ul>`);
    expect(press(`<ul><li>A<ul><li ${LOOK}>One</li></ul></li></ul>`, "<ul><li>A</li><li>One</li></ul>")).toBe(`<ul><li>A</li><li ${LOOK}>One</li></ul>`);
  });

  it("gives a list started on an empty line, and the empty lines among those selected, the spacing they had, and back again", () => {
    expect(press(`<p>Hi</p><p ${LOOK}><br></p>`, `<p>Hi</p><p ${LOOK}><ul><li><br></li></ul></p>`)).toBe(`<p>Hi</p><ul><li ${LOOK}><br></li></ul>`);
    expect(press('<div style="line-height: 2.4"><br></div>', '<div style="line-height: 2.4"><ul><li><br></li></ul></div>'), "in a line of its own")
      .toBe('<div style="line-height: 2.4"><ul><li style="line-height: 2.4"><br></li></ul></div>');
    const items = '<li style="line-height: 1.8">One</li><li style="line-height: 2.4"><br></li><li style="line-height: 3">&nbsp;</li><li>Two</li>';
    expect(press('<p style="line-height: 1.8">One</p><p style="line-height: 2.4"><br></p><p style="line-height: 3">&nbsp;</p><p>Two</p>',
      '<p style="line-height: 1.8"><ul><li>One</li><li><br></li><li>&nbsp;</li><li>Two</li></ul></p>')).toBe(`<ul>${items}</ul>`);
    expect(press("", "One<br><br>&nbsp;<br>Two"), "Bullets again")
      .toBe('<div style="line-height: 1.8">One</div><div style="line-height: 2.4"><br></div><div style="line-height: 3">&nbsp;</div>Two');
  });

  it("spaces only the line that was, when the lines come back in one paragraph", () => {
    expect(press('<ul><li>One</li><li style="line-height: 1.8">Two</li><li>Three</li></ul>', "<p>One<br>Two<br>Three</p>"))
      .toBe('<p>One</p><p style="line-height: 1.8">Two</p><p>Three</p>');
  });

  it("gives the line after a list, which Enter in an empty item makes, its items' spacing", () => {
    box.innerHTML = '<ul><li style="line-height: 2.4">Dana Lim</li><li style="line-height: 2.4"><br></li></ul><div>Bye</div>';
    const caret = (el: Node | null | undefined) => { window.getSelection()?.collapse(el ?? null, 0); return leavesList(box); };
    expect([caret(box.querySelector("li")), caret(box.lastChild), caret(box.querySelector("li:last-child"))]).toEqual([false, false, true]);
    keepLook(box, () => { box.replaceChildren(...build('<ul><li style="line-height: 2.4">Dana Lim</li></ul><div><br></div><div>Bye</div>')); });
    expect(box.innerHTML.replace(/;"/g, '"')).toBe('<ul><li style="line-height: 2.4">Dana Lim</li></ul><div style="line-height: 2.4"><br></div><div>Bye</div>');
  });

  it("changes nothing where no spacing was chosen", () => {
    expect(press("<div>One</div><div>Two</div>", "<ul><li>One</li><li>Two</li></ul>")).toBe("<ul><li>One</li><li>Two</li></ul>");
    expect(press("", "One<br>Two")).toBe("One<br>Two");
  });
});

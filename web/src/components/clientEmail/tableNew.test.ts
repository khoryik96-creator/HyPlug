import { afterEach, describe, expect, it } from "vitest";

import { insertTable, type TableSize } from "./tableNew";

const box = document.createElement("div");
document.body.append(box);
afterEach(() => { box.innerHTML = ""; });

const size: TableSize = { rows: 2, columns: 2, heading: false };
/** The caret at | in the message. */
function put(html: string, asked = size) {
  box.innerHTML = html.replace("|", '<i id="caret"></i>');
  const mark = box.querySelector("#caret"), at = document.createRange();
  if (mark) { at.setStartBefore(mark); at.collapse(true); mark.remove(); }
  const caret = insertTable(box, mark ? at : null, asked);
  expect((caret.startContainer as Element).closest("td, th"), "the caret in the first cell").toBe(box.querySelector("#new, table:not(.old) td, table:not(.old) th"));
  return box.innerHTML.replace(/<table (?!class)[\s\S]*?<\/table>/, "[table]");
}

describe("a new table in the message (1.262.0)", () => {
  it("is written as Outlook on Windows needs it: lines, padding and widths on the cells, headings like HyPlug's own tables", () => {
    put("<p>Hi</p><p>|<br></p>", { rows: 3, columns: 3, heading: true });
    const table = box.querySelector("table") as HTMLTableElement;
    expect(table.getAttribute("width")).toBe("100%");
    expect(table.getAttribute("style")).toBe("width:100%;border-collapse:collapse");
    expect([...table.rows].map((r) => [...r.cells].map((c) => c.tagName).join(""))).toEqual(["THTHTH", "TDTDTD", "TDTDTD"]);
    expect(table.tHead?.rows).toHaveLength(1);
    expect(table.querySelector("td")?.outerHTML).toBe('<td width="33%" style="width:33.33%;border:1px solid #c8c8d0;padding:6px 8px;text-align:left;vertical-align:top"><br></td>');
    expect(table.querySelector("th")?.getAttribute("style")).toContain("background-color:#f0edf9");
  });

  it("goes where the caret is, a line to write on below it", () => {
    expect(put("<p>Hi Mei,</p><p>|<br></p>")).toBe("<p>Hi Mei,</p>[table]<p><br></p>");
    expect(put("<p>See below:|</p><p>Regards</p>")).toBe("<p>See below:</p>[table]<p><br></p><p>Regards</p>");
    expect(put('<p style="color:red">Before <b>and| after</b></p>')).toBe('<p style="color:red">Before <b>and</b></p>[table]<p style="color:red"><b> after</b></p>');
    expect(put("Typed straight in|<div>Next</div>")).toBe("Typed straight in[table]<div><br></div><div>Next</div>");
    expect(put("<p>|Dana</p>"), "first in the message: a line above it too").toBe("<div><br></div>[table]<p>Dana</p>");
    expect(put("")).toBe("<div><br></div>[table]<div><br></div>");
  });

  it("goes below a list, a table or the candidates the caret is in, never against another table", () => {
    expect(put("<ul><li>Dana<ul><li>Au|dit</li></ul></li></ul><p>End</p>")).toBe("<ul><li>Dana<ul><li>Audit</li></ul></li></ul>[table]<div><br></div><p>End</p>");
    const old = '<table class="old"><tbody><tr><td>|A</td></tr></tbody></table>';
    expect(put(`<p>Hi</p>${old}<p><br></p>`)).toBe(`<p>Hi</p>${old.replace("|", "")}<div><br></div>[table]<p><br></p>`);
    expect(put(`<div data-candidate-summary="true">${old}<p><br></p></div>`)).toBe(`<div data-candidate-summary="true">${old.replace("|", "")}<p><br></p></div>[table]<div><br></div>`);
  });

  it("stands between two blocks when the caret is between them, never in a row or a list beside it", () => {
    const old = '<table class="old"><tbody><tr><td>Dana Lim</td><td>1 month</td></tr></tbody></table>', list = "<ul><li>Dana</li></ul>";
    // The empty line under a table taken out, or an undo: the caret after the message's last table.
    expect(put(`<p>Hi Mei,</p>${old}|`)).toBe(`<p>Hi Mei,</p>${old}<div><br></div>[table]<div><br></div>`);
    expect(put(`<p>Hi Mei,</p>${old}|<p>Regards</p>`)).toBe(`<p>Hi Mei,</p>${old}<div><br></div>[table]<p>Regards</p>`);
    // A table taken out just above another one, or a list.
    expect(put(`<p>Hi Mei,</p>|${old}`)).toBe(`<p>Hi Mei,</p>[table]<div><br></div>${old}`);
    expect(put(`<p>Hi Mei,</p>|${list}`)).toBe(`<p>Hi Mei,</p>[table]${list}`);
    expect(put(`<p>Hi Mei,</p>${list}|`)).toBe(`<p>Hi Mei,</p>${list}[table]<div><br></div>`);
    expect(put("<blockquote><p>One</p>|<p>Two</p></blockquote>")).toBe("<blockquote><p>One</p>[table]<p>Two</p></blockquote>");
  });

  it("marks a candidate's block or a signature once, and with no caret goes above the signature", () => {
    expect(put('<p data-candidate-id="c1">Dana| Lim</p>')).toBe('<p data-candidate-id="c1">Dana</p>[table]<p> Lim</p>');
    expect(put('<p>Hi</p><div data-signature="true">Dana| Lim</div>')).toBe('<p>Hi</p><div data-signature="true">Dana[table]<div> Lim</div></div>');
    expect(put('<p>Hi</p><div data-signature="true">Dana Lim</div>')).toBe('<p>Hi</p>[table]<div data-signature="true">Dana Lim</div>');
  });

  it("has the font of the words around it, and nothing that could end a style", () => {
    put(`<div style="font-family:'Segoe UI', sans-serif"><span style="font-size:11pt">Hi|</span></div>`);
    expect(box.querySelector("table td")?.getAttribute("style")).toContain(";font-family:Segoe UI, sans-serif;font-size:11pt");
    put('<p><font face="Georgia;position:fixed">Hi|</font></p>');
    expect((box.querySelector("table td") as HTMLElement).style.position).toBe("");
  });
});

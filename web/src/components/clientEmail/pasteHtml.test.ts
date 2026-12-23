// A paste keeps a table and plain formatting, nothing else (1.208.1).
import { afterEach, describe, expect, it, vi } from "vitest";

import { pastedHtml, pasteInto } from "./pasteHtml";
import { DETAILS, type Person, tableHtml } from "./shortlistHtml";

const details = DETAILS.filter((d) => ["currentSalary", "expectedSalary", "noticePeriod"].includes(d.id));
const people: Person[] = [
  { id: "cand_01jdx3p4q5r6s7t8v9w0x1y2z3", name: "Daniel Tan", values: { "[Current salary]": "RM 8,500 / month", "[Expected salary]": "RM 9,800 / month", "[Notice period]": "1 month" } },
  { name: "Aisyah Rahman", values: { "[Current salary]": "RM 7,200 / month" } },
];

/** What the clipboard holds after copying HyPlug's salary table from an email (as Chrome writes it). */
const copied = `<meta charset="utf-8"><style>td { color: red }</style><!--StartFragment-->${tableHtml(people, details)}<!--EndFragment-->`;

const parse = (html: string) => {
  const box = document.createElement("div");
  box.innerHTML = html;
  return box;
};

describe("pasting into a message", () => {
  it("keeps HyPlug's salary table: its rows, cells, lines and spacing", () => {
    const box = parse(pastedHtml(copied));
    const table = box.querySelector("table");
    expect(table?.getAttribute("style")).toBe("border-collapse: collapse");
    expect([...box.querySelectorAll("tr")].map((r) => [...r.cells].map((c) => c.textContent))).toEqual([
      ["Candidate", "Current salary", "Expected salary", "Notice period"],
      ["Daniel Tan", "RM 8,500 / month", "RM 9,800 / month", "1 month"],
      ["Aisyah Rahman", "RM 7,200 / month", "—", "—"],
    ]);
    expect(box.querySelector("th")?.getAttribute("style")).toBe(
      "border: 1px solid #c8c8d0; padding: 6px 8px; text-align: left; vertical-align: top; background-color: #f0edf9");
    expect(box.querySelector("td")?.getAttribute("style")).toBe("border: 1px solid #c8c8d0; padding: 6px 8px; text-align: left; vertical-align: top");
  });

  it("keeps a table's lines drawn one side at a time, as Outlook keeps them (1.228.1)", () => {
    const box = parse(pastedHtml(`<table style="border-collapse:collapse;border:none"><tr><td style="border:solid #C8C8D0 1.0pt;border-left:none;padding:4.5pt">A</td>` +
      `<td style="border-top:none;border-left:none;border-bottom:solid #C8C8D0 1.0pt;border-right:solid #C8C8D0 1.0pt">B</td></tr></table>`));
    const [a, b] = [...box.querySelectorAll("td")];
    expect(a?.getAttribute("style")).toBe("border: solid #C8C8D0 1.0pt; border-left: none; padding: 4.5pt");
    expect(b?.getAttribute("style")).toBe("border-top: none; border-right: solid #C8C8D0 1.0pt; border-bottom: solid #C8C8D0 1.0pt; border-left: none");
  });

  it("keeps none of HyPlug's marks: a pasted salary is words, not a field put in", () => {
    const html = pastedHtml(copied);
    expect(html).not.toMatch(/data-|title=|<span/);
    expect(html).not.toContain("<style");
    expect(html).not.toContain("color: red");
  });

  it("leaves out what runs, loads, hides or styles beyond a table", () => {
    const html = pastedHtml(`<div class="WordSection1" id="x" onclick="steal()"><p class="MsoNormal" style="font-family:Comic Sans MS;color:#f00;text-align:center">Hello <o:p>&nbsp;</o:p></p>
      <script>steal()</script><img src="https://tracker.example.test/open.gif" width="1" height="1">
      <span style="display:none">hidden preheader</span><div style="mso-hide:all">Word's hidden</div><p hidden>also hidden</p>
      <table border="1" style="width:600px;border:1px solid url(https://x.example.test/a.png)"><tr><td colspan="2" rowspan="x" onmouseover="steal()" style="background:url(https://x.example.test/b.png);padding:4px">Cell</td></tr></table>
      <a href="javascript:steal()">bad link</a> <a href="https://example.test/jd" target="_blank" onclick="steal()">JD</a> <a href="mailto:hr@example.test">mail</a>
      <span style="font-weight:700;font-size:20px">bold</span></div>`);
    expect(html.replace(/\s+/g, " ")).toBe('<div><p style="text-align: center">Hello </p> '
      + '<table><tbody><tr><td style="padding: 4px" colspan="2">Cell</td></tr></tbody></table> '
      + 'bad link <a href="https://example.test/jd">JD</a> <a href="mailto:hr@example.test">mail</a> '
      + '<span style="font-weight: 700">bold</span></div>');
  });

  it("leaves out words held inside what cannot be seen, not only its own (1.208.2)", () => {
    expect(pastedHtml('<div style="opacity:0"><span>Preview: your shortlist inside</span><p>RM 9,800</p></div>'
      + '<div style="visibility:hidden"><p>Also hidden</p></div><div style="max-height:0;overflow:hidden"><p>Mobile only</p></div>'
      + '<div style="max-height:0px">cut <b>bold, shown</b></div><p>Hi Mei Ling,</p>'))
      .toBe("<div><b>bold, shown</b></div><p>Hi Mei Ling,</p>");
  });

  it("keeps plain formatting: paragraphs, bold, italic, underline, lists; headings as paragraphs", () => {
    expect(pastedHtml("<h2>Shortlist</h2><p><b>Daniel</b> <i>Tan</i> <u>now</u><br>next</p><ul><li>one</li></ul><ol><li>two</li></ol>"))
      .toBe("<p>Shortlist</p><p><b>Daniel</b> <i>Tan</i> <u>now</u><br>next</p><ul><li>one</li></ul><ol><li>two</li></ol>");
  });

  it("leaves out the browser's mark of a copy ending at a line's end", () => {
    expect(pastedHtml('<table><tr><td>a</td></tr></table><br class="Apple-interchange-newline">')).toBe("<table><tbody><tr><td>a</td></tr></tbody></table>");
  });

  it("gives nothing when there is nothing to show, so the plain text is pasted", () => {
    expect(pastedHtml("")).toBe("");
    expect(pastedHtml("<meta charset='utf-8'><img src='https://x.example.test/a.png'><style>p{}</style>")).toBe("");
  });
});

describe("putting a pasted table in", () => {
  afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(document, "execCommand"); });

  it("goes in through the browser (Undo takes it out), its styles given back where the browser dropped them", () => {
    const box = document.createElement("div");
    box.innerHTML = "<p>Hi,</p>";
    document.body.append(box);
    const range = document.createRange();
    range.selectNodeContents(box);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    // As Chrome's insertHTML does: styles matching the editor's (border-collapse, text-align: left) dropped.
    const insertHTML = vi.fn((_command: string, _ui: boolean, html: string) => {
      box.insertAdjacentHTML("beforeend", html.replace(/border-collapse: collapse|; text-align: left/g, ""));
      return true;
    });
    Object.defineProperty(document, "execCommand", { configurable: true, value: insertHTML });
    const table = '<table style="border-collapse: collapse"><tbody><tr><th style="border: 1px solid #c8c8d0; text-align: left">Daniel Tan</th></tr></tbody></table>';
    pasteInto(box, table);
    expect(insertHTML).toHaveBeenCalledOnce();
    expect(box.innerHTML).toBe(`<p>Hi,</p>${table}`);
    box.remove();
  });
});

describe("pasting from other mail and pages", () => {
  it("keeps the columns of a responsive email, whose wrapper has no font size", () => {
    expect(pastedHtml('<td style="direction:ltr;font-size:0px;padding:20px 0"> <div style="font-size:13px">RM 8,500</div><span style="font-size:0">gap</span></td>'))
      .toBe("<div>RM 8,500</div>");
  });

  it("keeps the lines of a table from Outlook or Word, in colours the server takes", () => {
    expect(pastedHtml("<table><tr><td style='border:solid windowtext 1.0pt;background:window;padding:0cm 5.4pt'><p class=MsoNormal><st1:City>Kuala Lumpur</st1:City><o:p></o:p></p></td></tr></table>"))
      .toBe('<table><tbody><tr><td style="border: solid black 1.0pt; padding: 0cm 5.4pt; background-color: white"><p>Kuala Lumpur</p></td></tr></tbody></table>');
  });

  it("puts in no words from a picture drawn in the page (SVG)", () => {
    expect(pastedHtml('<p>Location<svg><title>Pin icon</title><style>.a{fill:#333}</style><text>x</text></svg>: Penang</p>')).toBe("<p>Location: Penang</p>");
  });

  it("keeps a table made here as wide as the message (1.260.0)", () => {
    const pasted = parse(pastedHtml('<table width="100%" style="width:100%;border-collapse:collapse"><tbody><tr><td width="50%" style="width:50%">June</td><td width="50%" style="width:50%">July</td></tr></tbody></table>'));
    const table = pasted.querySelector("table"), cell = pasted.querySelector("td");
    expect([table?.getAttribute("width"), table?.style.width]).toEqual(["100%", "100%"]);
    expect([cell?.getAttribute("width"), cell?.style.width]).toEqual(["50%", "50%"]);
    expect(parse(pastedHtml('<table width="1400" style="width:1400px"><tbody><tr><td>x</td></tr></tbody></table>')).querySelector("table")?.style.width, "a fixed one still shrinks to fit").toBe("");
  });

  it("keeps the line spacing of a signature pasted as it looks (1.260.0)", () => {
    expect(parse(pastedHtml('<p style="line-height:1.8">Dana Lim</p>', { picture: () => null })).querySelector("p")?.style.lineHeight).toBe("1.8");
  });
});

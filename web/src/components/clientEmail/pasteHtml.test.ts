// A paste keeps a table and plain formatting, nothing else (1.207.2).
import { describe, expect, it } from "vitest";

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
  const table = '<table style="border-collapse: collapse"><tbody><tr><th style="text-align: left">Daniel Tan</th></tr></tbody></table>';
  /** An editor holding html, the cursor after `at` characters of its first paragraph. */
  function editor(html: string, at: number) {
    const box = document.createElement("div");
    box.innerHTML = html;
    document.body.append(box);
    const range = document.createRange();
    const text = box.querySelector("p")?.firstChild;
    if (text?.nodeType === Node.TEXT_NODE) range.setStart(text, at);
    else range.setStart(box.querySelector("p") ?? box, 0);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    return box;
  }

  it("splits the paragraph it lands in, keeping the table's styles as written", () => {
    const box = editor("<p>Hello world</p>", 6);
    pasteInto(box, table);
    expect(box.innerHTML).toBe(`<p>Hello </p>${table}<p>world</p>`);
    box.remove();
  });

  it("takes the place of an empty line, with a line to type on after it", () => {
    const box = editor("<p>Hi,</p><p><br></p>", 0);
    const empty = box.querySelectorAll("p")[1];
    const range = document.createRange();
    if (empty) range.setStart(empty, 0);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    pasteInto(box, table);
    expect(box.innerHTML).toBe(`<p>Hi,</p>${table}<p><br></p>`);
    expect(window.getSelection()?.anchorNode).toBe(box.lastChild); // the cursor on that line
    box.remove();
  });

  it("puts words without a table in as the browser would", () => {
    const box = editor("<p>Hello world</p>", 6);
    pasteInto(box, "<b>dear</b> ");
    expect(box.innerHTML).toBe("<p>Hello <b>dear</b> world</p>");
    box.remove();
  });
});

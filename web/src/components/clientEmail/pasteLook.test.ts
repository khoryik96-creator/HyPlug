// A signature looks as it did where it was copied from: what Word's style
// block and an older page's attributes say of it is on its elements, as the
// server keeps it, and nothing of the block itself comes along.
import { afterEach, describe, expect, it, vi } from "vitest";

import { type Look, pastedHtml, pasteInto } from "./pasteHtml";

const LOOK: Look = { picture: () => null };
const box = (html: string) => { const el = document.createElement("div"); el.innerHTML = pastedHtml(html, LOOK); return el; };
const styleOf = (el: Element | null | undefined) => el?.getAttribute("style");
const word = (css: string, body: string) => `<html><head><style><!--\n${css}\n--></style></head><body lang=EN-MY><!--StartFragment-->${body}<!--EndFragment--></body></html>`;

describe("the look Word and Outlook keep in a style block", () => {
  it("puts it on the words: an element, a class, both, a link, alone or in a list", () => {
    const el = box(word(`/* Style Definitions */ @font-face {font-family:"Cambria Math"; panose-1:2 4 5 3;}
      p.MsoNormal, li.MsoNormal {margin:0cm;mso-pagination:widow-orphan;font-size:11.0pt;font-family:"Georgia",serif;color:#1F3864;}
      span.EmailStyle17 {mso-style-type:personal;font-family:"Arial",sans-serif;color:windowtext;}
      a:link, span.MsoHyperlink {color:#C00000;text-decoration:underline;} a:visited {color:#954F72} .role {font-style:italic}
      @page WordSection1 {size:612.0pt 792.0pt;} @media print { p.MsoNormal {color:red} } p.MsoNormal b {color:lime}`,
    `<p class=MsoNormal>Dana Lim <b>x</b><o:p></o:p></p><p class=MsoNormal><span class=EmailStyle17>Senior <i class="role">Consultant</i></span></p><p class=MsoNormal><a href="https://northwind.example">northwind.example</a></p>`));
    const line = "color: #1F3864; font-family: Georgia,serif; font-size: 11.0pt";
    expect([...el.children].map((n) => [n.tagName, styleOf(n)])).toEqual([["DIV", line], ["DIV", line], ["DIV", line]]);
    expect(styleOf(el.querySelector("b"))).toBeNull();
    expect(styleOf(el.querySelector("span"))).toBe("color: black; font-family: Arial,sans-serif");
    expect(styleOf(el.querySelector("i"))).toBe("font-style: italic");
    expect(styleOf(el.querySelector("a"))).toBe("text-decoration: underline; color: #C00000");
    expect(el.innerHTML).not.toMatch(/mso|<style|class=|WordSection|Cambria|red|lime|954F72/i);
  });

  it("goes by the element's own style first, then the more exact rule, then the later one", () => {
    const el = box(word("p.a {color:red} p {color:blue; font-size:9pt} p.a {color:green; font-size:10pt} .b {color:navy !important}",
      `<p class="a" style="font-size:14pt">Dana</p><p class="b" style="color:red">Lim</p>`));
    expect([...el.children].map(styleOf)).toEqual(["color: green; font-size: 14pt", "color: navy; font-size: 9pt"]);
  });

  it("reads a font written in one, as a Mac's mail and notes write it", () => {
    const el = box(`<style>p.p1 {margin: 0.0px 0.0px 0.0px 0.0px; font: italic 13.0px/1.4 'Helvetica Neue', Arial; color: #7352d8}</style><p class="p1">Dana Lim</p>`);
    expect(el.innerHTML).toBe('<div style="font-weight: normal; font-style: italic; color: #7352d8; font-family: Helvetica Neue, Arial; font-size: 13.0px; line-height: 1.4">Dana Lim</div>');
  });

  it("lets nothing through that loads, runs, places or hides, and leaves out what the block hides", () => {
    const el = box(`<style>p {color:expression(alert(1)); background:url(https://x.example.test/a.png); position:fixed; font-family:var(--x)}
      .pre {display:none} @import url(https://x.example.test/b.css); i {color:red}</style><p>Dana</p><i>Lim</i><div class="pre">Preview</div>`);
    expect(el.innerHTML).toBe('<p>Dana</p><i style="color: red">Lim</i>');
  });
});

describe("a signature laid out as a table", () => {
  it("keeps the font, size and colour set on the table, a row or a cell, and its shading, place and room set as attributes", () => {
    const el = box(`<table cellpadding="0" cellspacing="0" style="font-family: Arial, sans-serif; font-size: 13px; color: #7352d8"><tr valign="top" style="color:#333333"><td style="padding-right:12px">Dana</td>
      <td bgcolor="eeeeee" valign="bottom" style="border-left:2px solid #7352d8;padding-left:12px;font-size:11px">Lim</td></tr></table>`);
    expect(styleOf(el.querySelector("table"))).toBe("border-collapse: collapse; color: #7352d8; font-family: Arial, sans-serif; font-size: 13px");
    expect(styleOf(el.querySelector("tr"))).toBe("color: #333333");
    expect([...el.querySelectorAll("td")].map(styleOf)).toEqual(["padding: 0 12px 0 0; vertical-align: top",
      "border-left: 2px solid #7352d8; padding: 0 0 0 12px; vertical-align: bottom; background-color: #eeeeee; font-size: 11px"]);
    expect(styleOf(box('<table cellpadding="6"><tr><td>Dana</td></tr></table>').querySelector("td"))).toBe("padding: 6px");
  });

  it("keeps its lines however they were written, and a bar of colour as a line", () => {
    const el = box(`<table cellpadding="0"><tr><td style="border-width: medium 3px medium medium; border-style: none solid none none; border-color: currentcolor rgb(115, 82, 216) currentcolor currentcolor; border-image: initial">Dana</td><td>Lim</td></tr>
      <tr><td height="3" colspan="2" bgcolor="#7352D8" style="font-size:0"></td></tr></table>`);
    const cells = [...el.querySelectorAll("td")];
    expect(styleOf(cells[0])).toBe("border-right: 3px solid rgb(115, 82, 216); padding: 0");
    expect(styleOf(cells[2])).toBe("border-top: 3px solid #7352D8; padding: 0; font-size: 0; line-height: 0");
  });
});

describe("a signature's lines, rules and headings", () => {
  it("keeps a line drawn above or below a paragraph", () => {
    expect(box(`<div style='border:none;border-bottom:solid #7352D8 1.5pt;padding:0cm 0cm 1.0pt 0cm'><p class=MsoNormal style='border:none'>Dana</p></div><p style="border-top:1px solid windowtext">Lim</p>
      <div style="height:4px;background:#0a7d4f"></div><div style="border:1px solid red">framed</div>`).innerHTML.replace(/\s*\n\s*/g, ""))
      .toBe('<div style="border-bottom: 1.5pt solid #7352D8"><div>Dana</div></div><p style="border-top: 1px solid black">Lim</p><div style="border-top: 4px solid #0a7d4f"></div><div>framed</div>');
  });

  it("keeps a rule, in its colour, however it was given", () => {
    const rules = ['<hr style="border:0;border-top:2px solid #7352D8">', '<hr color="#7352D8" size="3">', '<hr style="height:1px;border:none;background-color:#7352D8">',
      "<hr size=2 width=\"100%\" noshade style='color:#7352D8' align=center>", "<hr>"];
    const line = (width: number) => `border: none; border-top: ${String(width)}px solid #7352D8; color: #7352D8`;
    expect([...box(`<p>Dana</p>${rules.join("")}`).querySelectorAll("hr")].map(styleOf)).toEqual([line(2), line(3), line(1), line(2), null]);
    expect(box('<p>Dana</p><hr style="display:none;border-top:1px solid red"><p>Lim</p>').querySelector("hr"), "hidden where it was copied from").toBeNull();
    // Chrome writes the page's own white and black on a copy's outermost elements: a plain rule stays plain.
    const chrome = "color: rgb(0, 0, 0); background-color: rgb(255, 255, 255); -webkit-text-stroke-width: 0px";
    expect(box(`<hr style="${chrome}"><div style="${chrome}">Dana</div>`).innerHTML).toBe('<hr><div style="color: rgb(0, 0, 0)">Dana</div>');
  });

  it("keeps a heading's weight and size, and lines close together close", () => {
    expect(box('<h3 style="margin:0;color:#7352D8">Dana Lim</h3><p style="margin:0 0 4px">Senior Consultant</p><p>Northwind Trading</p><font size="2" face="Verdana" color="#333333">KL</font>').innerHTML)
      .toBe('<div style="font-weight: bold; color: #7352D8; font-size: 1.17em">Dana Lim</div><div>Senior Consultant</div><p>Northwind Trading</p>'
        + '<span style="color: #333333; font-family: Verdana; font-size: 13px">KL</span>');
  });

  it("is kept for a signature alone: any other paste is as it was", () => {
    expect(pastedHtml(word("p.MsoNormal {color:#1F3864;font-weight:bold}", '<p class=MsoNormal style="border-top:1px solid red;color:red">Dana</p><hr color="red"><table cellpadding="4"><tr><td bgcolor="red" valign="top">Lim</td></tr></table>')))
      .toBe("<p>Dana</p><table><tbody><tr><td>Lim</td></tr></tbody></table>");
  });
});

describe("a new signature pasted over the old one", () => {
  afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

  const paste = (section: string, old: string, all: boolean) => {
    document.body.innerHTML = `<section class="${section}"><div contenteditable="true">${old}</div></section>`;
    const editor = document.querySelector<HTMLElement>("[contenteditable]") as HTMLElement;
    const inner = editor.querySelector("div") as Element;
    const range = document.createRange();
    range.selectNodeContents(inner);
    if (!all) range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    pasteInto(editor, "<div>Dana Lim</div>");
    return editor.innerHTML;
  };
  const georgia = (words: string) => `<div style="font-family: Georgia">${words}</div>`;

  it("takes nothing of the old one's font, emptied first or selected whole", () => {
    expect(paste("email-signature", georgia("<br>"), false)).toBe("<div>Dana Lim</div>");
    expect(paste("email-signature", georgia("Old name"), true)).toBe("<div>Dana Lim</div>");
    expect(paste("email-signature", georgia("Regards,"), false)).toBe(georgia("Regards,<div>Dana Lim</div>"));
    expect(paste("message", georgia("<br>"), false)).toBe(georgia("<br><div>Dana Lim</div>")); // any other box: where the cursor is
  });
});

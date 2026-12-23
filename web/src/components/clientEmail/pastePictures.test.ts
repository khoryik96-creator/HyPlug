// What a pasted signature is made of: its words as they look, its links and
// its pictures, also the ones Outlook and Word copy beside the text (1.254.6).
import { describe, expect, it } from "vitest";

import { pastedPictures, rtfPictures } from "./pastePictures";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const hex = Array.from(atob(PNG), (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
const file = (name = "image.png", type = "image/png") => new File([Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0))], name, { type });
const clip = (html: string, more: { rtf?: string; files?: File[] } = {}) => ({
  files: more.files ?? [], getData: (type: string) => (type === "text/html" ? html : type === "text/rtf" ? more.rtf ?? "" : ""),
}) as unknown as DataTransfer;
const box = (html = "") => { const el = document.createElement("div"); el.innerHTML = html; return el; };

const OUTLOOK = `<html><head><style>p.MsoNormal {margin:0cm}</style></head><body lang=EN-US><!--StartFragment-->
<p class=MsoNormal><b><span style='font-size:14.0pt;font-family:"Segoe UI",sans-serif;color:#7352D8;mso-ligatures:none'>Dana Lim</span></b><o:p></o:p></p>
<p class=MsoNormal><span style='color:#444444'>Senior Consultant</span></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<p class=MsoNormal><a href="https://northwind.example/jobs"><span style='text-decoration:none'><!--[if gte vml 1]><v:shape><v:imagedata src="file:///C:/Users/x/image001.png"/></v:shape><![endif]--><![if !vml]><img width=480 height=120 src="file:///C:/Users/x/image001.png" alt="Northwind banner"><![endif]></span></a></p>
<p class=MsoNormal><a href="tel:+60312345678">+60 3-1234 5678</a> | <a href="javascript:steal()">x</a><img width=1 height=1 src="https://track.example/o.gif"></p>
<!--EndFragment--></body></html>`;

describe("a signature pasted with its pictures", () => {
  it("keeps Outlook's look, its links, and the picture from beside the text, inside its link", () => {
    const rtf = `{\\rtf1 {\\*\\shppict{\\pict{\\*\\picprop\\shplid1025{\\sp{\\sn pictureGray}{\\sv 0}}}\\picscalex100\\pngblip\\bliptag-12{\\*\\blipuid 0123456789abcdef}\n${hex.slice(0, 60)}\n${hex.slice(60)}}}{\\nonshppict{\\pict\\wmetafile8 0100}}}`;
    const got = pastedPictures(clip(OUTLOOK, { rtf }));
    const el = box(got?.html);
    expect(got?.pictures).toHaveLength(1);
    expect(got?.lost).toBe(0);
    expect(got?.pictures[0]).toMatchObject({ name: "Northwind banner", width: 480 });
    expect(got?.pictures[0]?.blob.size).toBe(atob(PNG).length);
    const img = el.querySelector("img[data-adding]");
    expect(img?.closest("a")?.getAttribute("href")).toBe("https://northwind.example/jobs");
    expect(el.querySelectorAll("img")).toHaveLength(1); // not the dot that says the email was read
    expect(el.innerHTML).toContain("Segoe UI");
    expect(el.innerHTML).toMatch(/color: (?:#7352D8|rgb\(115, 82, 216\))/i);
    expect(el.innerHTML).not.toMatch(/mso|o:p|javascript|file:/i);
    expect(el.querySelector('a[href="tel:+60312345678"]')).toBeTruthy();
    expect(el.querySelector("p")).toBeNull(); // its lines stay close, as in Outlook
    expect(el.children[2]?.outerHTML).toBe("<div><br></div>"); // and its empty line a line
  });

  it("says how many pictures could not be copied, and never puts one in another's place", () => {
    const two = '<p>Dana</p><img src="file:///C:/a.png"><img src="file:///C:/b.png">';
    const one = `{\\rtf1 {\\pict\\pngblip ${hex}}}`;
    const got = pastedPictures(clip(two, { rtf: one }));
    expect(got?.pictures).toHaveLength(0);
    expect(got?.lost).toBe(2);
    expect(box(got?.html).textContent).toBe("Dana");
  });

  it("takes the logo when the dot beside it that says the email was read is copied along too", () => {
    const logo = '<img width=480 height=120 src="file:///C:/image001.png" alt="Northwind banner">';
    const dot = '<img width=1 height=1 src="https://track.example/o.gif">';
    const small = "ffd8ffe000104a464946000102";
    const both = `{\\rtf1 {\\pict\\jpegblip ${small}}{\\pict\\pngblip ${hex}}}`;
    const taken = (html: string, rtf: string) => { const got = pastedPictures(clip(html, { rtf })); return [got?.pictures.map((p) => [p.name, p.blob.type]), got?.lost]; };
    const banner = [[["Northwind banner", "image/png"]], 0];
    expect(taken(`<p>${dot}Dana Lim</p>${logo}`, both)).toEqual(banner); // the dot's own picture, not the logo's, is left out
    expect(taken(`<p>${dot}Dana Lim</p>${logo}`, `{\\rtf1 {\\pict\\pngblip ${hex}}}`)).toEqual(banner);
    expect(taken(`<p>${dot}Dana Lim</p>${logo}${logo}`, `{\\rtf1 {\\pict\\pngblip ${hex}}}`)).toEqual([[], 2]);
  });

  it("takes a line drawn with a picture, and says nothing of a spacer it cannot have", () => {
    const line = '<img width=480 height=2 src="file:///C:/image002.png" alt="Line">', logo = '<img width=200 height=50 src="file:///C:/image001.png" alt="Logo">';
    const pict = `{\\pict\\pngblip ${hex}}`;
    const taken = (html: string, more: { rtf?: string; files?: File[] }) => { const got = pastedPictures(clip(`<p>Dana Lim</p>${html}`, more)); return [got?.pictures.map((p) => [p.name, p.width, p.height]), got?.lost]; };
    expect(taken(line, { rtf: `{\\rtf1 ${pict}}` })).toEqual([[["Line", 480, 2]], 0]);
    expect(taken(logo + line, { rtf: `{\\rtf1 ${pict}${pict}}` })).toEqual([[["Logo", 200, 50], ["Line", 480, 2]], 0]);
    expect(taken(logo + line, { files: [file()] })).toEqual([[["Logo", 200, 50]], 0]); // the logo's is not taken for the line's
  });

  it("takes a picture on its own, with the link it was copied with", () => {
    const got = pastedPictures(clip('<a href="https://northwind.example"><img src="https://northwind.example/b.png" width="300"></a>', { files: [file()] }));
    expect(got?.pictures).toEqual([expect.objectContaining({ name: "Picture", width: 300 })]);
    expect(box(got?.html).querySelector("a > img")?.closest("a")?.getAttribute("href")).toBe("https://northwind.example");
    expect(pastedPictures(clip("", { files: [file("banner.png")] }))?.pictures[0]?.name).toBe("banner.png");
    expect(pastedPictures(clip("", { files: [file("notes.pdf", "application/pdf")] }))).toBeNull();
  });

  it("takes pictures written into the text, and keeps one already in HyPlug as it is", () => {
    const id = "ebn_01jdx3p4q5r6s7t8v9w0x1y2z3";
    const got = pastedPictures(clip(`<p>Dana</p><img src="data:image/png;base64,${PNG}" style="width:3in;width:90pt"><img data-banner-id="${id}" src="blob:x">`));
    expect(got?.pictures).toEqual([expect.objectContaining({ width: 120 })]);
    expect(box(got?.html).querySelector(`img[data-banner-id="${id}"]`)).toBeTruthy();
    expect(got?.html).not.toContain("base64");
  });

  it("reads a picture as Word writes it, its digits right after the group before them", async () => {
    const jpeg = "ffd8ffe000104a46494600010100000100010000ffd9";
    const word = (kind: string, digits: string, tag: string) => `{\\*\\shppict{\\pict{\\*\\picprop\\shplid1025{\\sp{\\sn shapeType}{\\sv 75}}{\\sp{\\sn fFlipH}{\\sv 0}}}`
      + `\\picscalex100\\picscaley100\\piccropl0\\piccropr0\\picw12700\\pich3175\\picwgoal7200\\pichgoal1800${kind}\\bliptag${tag}{\\*\\blipuid 461df80c8e8e3ef2e6ec90a6ea3e8ebf}${digits}}}`
      + `{\\nonshppict{\\pict\\picscalex100\\picw12700\\pich3175\\wmetafile8\\bliptag${tag}{\\*\\blipuid 461df80c8e8e3ef2e6ec90a6ea3e8ebf}010009000003}}`;
    const got = rtfPictures(`{\\rtf1\\ansi\\pard ${word("\\pngblip", hex, "1176364044")}\\par ${word("\\jpegblip", jpeg, "-1789211234")} Dana Lim}`);
    expect(got.map((b) => [b.type, b.size])).toEqual([["image/png", hex.length / 2], ["image/jpeg", jpeg.length / 2]]);
    const bytes = await new Promise<ArrayBuffer>((resolve) => { const r = new FileReader(); r.onload = () => { resolve(r.result as ArrayBuffer); }; r.readAsArrayBuffer(got[0] as Blob); });
    expect(Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("")).toBe(hex);
  });

  it("knows how large a picture was shown: by its style first, its height, and no wider than its max-width", () => {
    const as = (attributes: string) => { const p = pastedPictures(clip(`<p style="font-size:12pt">Dana <img src="data:image/png;base64,${PNG}" ${attributes}></p>`))?.pictures[0]; return [p?.width, p?.height, p?.most]; };
    expect(as('height="24"')).toEqual([undefined, 24, undefined]);
    expect(as('style="height:18pt"')).toEqual([undefined, 24, undefined]);
    expect(as('width="96" height="96" style="height: 24px; width: auto"')).toEqual([undefined, 24, undefined]);
    expect(as('style="height:1.5em"')).toEqual([undefined, 24, undefined]); // of the 12 pt words it stands in
    expect(as('style="width:5.5em"')).toEqual([88, undefined, undefined]);
    expect(as('width="600" style="width:300px"')[0]).toBe(300);
    expect(as('width="300" style="width:100%;max-width:120px;height:auto"')).toEqual([120, undefined, 120]);
    expect(as('style="max-width:24px"')).toEqual([undefined, undefined, 24]);
    expect(as('width="100%"')).toEqual([undefined, undefined, undefined]);
  });

  it("reads only PNG and JPEG pictures of an RTF clipboard", () => {
    expect(rtfPictures(`{\\rtf1 {\\pict\\emfblip ${hex}}{\\pict\\jpegblip ffd8ffe000104a464946000102}}`).map((b) => b.type)).toEqual(["image/jpeg"]);
    expect(rtfPictures("no pictures")).toEqual([]);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import { called, findTarget, isOpen, nameOf, pressable, seenAs } from "./findTarget";
import type { Target } from "./guideTypes";

const any = () => true; // JSDOM draws nothing
const find = (t: Target) => findTarget(t, document, any);
const el = (sel: string) => { const e = document.querySelector<HTMLElement>(sel); if (!e) throw new Error(sel); return e; };
afterEach(() => { document.body.innerHTML = ""; });

describe("what a step names, found on the page", () => {
  it("knows a control by its label, its words or what an empty box suggests", () => {
    document.body.innerHTML = `<button id="a" aria-label="Email"><svg/></button><label>Paragraphs<select id="b"><option>Aligned left</option><option>Justified</option></select></label>
      <input id="c" placeholder="Search candidates"><label><input id="d" type="checkbox"> Blind CV (no name or contact details)</label><button id="e"> Add
        job </button>`;
    expect(["#a", "#c", "#d", "#e"].map((s) => nameOf(el(s)))).toEqual(["Email", "Search candidates", "Blind CV (no name or contact details)", "Add job"]);
    expect(find({ role: "list", name: "Paragraphs" })?.id).toBe("b");
    expect(find({ role: "tick", name: "Blind CV" })?.id).toBe("d");
  });

  it("takes the name with a count behind it, never a longer name; with a star, whatever follows", () => {
    expect([called("Filters, 2 on", "Filters"), called("Jobs 4", "Jobs"), called("Emails sent", "Email"), called("Email client", "Email")]).toEqual([true, true, false, false]);
    expect([called("Move Dana Lim on Business Analyst", "Move *"), called("Remove Dana", "Move *")]).toEqual([true, false]);
    expect([called("Dana.docx Formatted CV · 12 Dec", "*Formatted CV*"), called("Dana.docx Their CV", "*Formatted CV*")]).toEqual([true, false]);
  });

  it("prefers the first name given, keeps to its part of the page, and tells a tab from a button", () => {
    document.body.innerHTML = `<button id="far">Add job</button><div class="form"><button id="near">Add job</button></div>
      <button role="tab" id="tab">Email</button><button id="again">Format again</button><button id="format">Format CV</button>`;
    expect(find({ role: "button", name: "Add job", near: ".form" })?.id).toBe("near");
    expect(find({ role: "button", name: ["Format CV", "Format again"] })?.id).toBe("format");
    expect(find({ role: "button", name: "Email" })).toBeNull();
    expect(find({ role: "tab", name: "Email" })?.id).toBe("tab");
  });

  it("lights the words of a hidden file box, and reads no picture as a word", () => {
    document.body.innerHTML = `<label id="l" for="f"><span aria-hidden="true">⬆</span> Drop CVs anywhere to upload</label><input id="f" type="file"><label id="t"><input id="c" type="checkbox"> Blind CV</label>`;
    expect(find({ role: "box", name: "Drop CVs anywhere to upload" })?.id).toBe("f");
    expect([seenAs(el("#f")).id, seenAs(el("#c")).id]).toEqual(["l", "t"]);
  });

  it("finds the first record of a list by its address, not one kept open as a tab", () => {
    document.body.innerHTML = `<div class="open-tabs"><a href="#/candidates/cand_1">Old</a></div><a href="#/candidates/duplicates">Possible duplicates</a><a id="r" href="#/candidates/cand_2">Dana Lim</a>`;
    expect(find({ role: "record", name: "#/candidates/cand_" })?.id).toBe("r");
  });

  it("finds a part of a Settings page as Settings' own search does, on the page shown", () => {
    document.body.innerHTML = `<div class="settings-body" hidden><h3>Email signature</h3></div>
      <div class="settings-body"><h3 id="s">Email signature</h3><h4 id="f">Failed <span>(3)</span></h4><h4 id="feed">Where to find it</h4></div>`;
    const shown = (e: Element) => !e.closest("[hidden]");
    const part = (name: string) => findTarget({ role: "setting", name }, document, shown)?.id;
    expect([part("email-signature"), part("failed"), part("where-to-find-it"), part("nothing-here")]).toEqual(["s", "f", "feed", undefined]);
  });

  it("sees what is open already", () => {
    document.body.innerHTML = `<details open><summary id="a">More</summary></details><details><summary id="b">More</summary></details><button id="c" aria-expanded="true">Menu</button>`;
    expect(["#a", "#b", "#c"].map((s) => isOpen(el(s)))).toEqual([true, false, true]);
  });

  it("presses nothing that sends a form or is greyed out until the page has loaded", () => {
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    document.body.innerHTML = `<button id="a">Add job</button><button id="b" disabled>New appointment</button><form><button id="c">Add job</button><button id="d" type="button">Change</button></form>`;
    expect(["#a", "#b", "#c", "#d"].map((s) => pressable(el(s)))).toEqual([true, false, false, true]);
    vi.restoreAllMocks();
  });
});

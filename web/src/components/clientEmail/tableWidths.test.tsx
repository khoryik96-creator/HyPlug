// The widths someone gives the columns of a candidates' table are there again in the next one they put in (1.302.0).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { renderWithClient } from "../../test-utils";
import { RichEditor } from "./RichEditor";
import { ShortlistPanel, type useShortlist } from "./Shortlist";
import { DETAILS, type Person, tableHtml } from "./shortlistHtml";
import { keptWidths } from "./tableWidths";

// jsdom draws nothing, so a table is laid out here as a browser does it: a column is as wide as is set on it, else SHOWN; where
// the message has no room for them all they are narrowed, none below its longest word nor the least width set on it.
const SHOWN = 140, WORD = 50;
let room: number; // inside the message box
const px = (value: string | undefined) => parseFloat(value ?? "") || 0;
function laidOut(table: HTMLTableElement): number[] {
  const cells = [...table.rows[0]?.cells ?? []], sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
  const least = cells.map((c) => Math.max(WORD, ...[...table.rows].map((r) => px(r.cells[c.cellIndex]?.style.minWidth))));
  const most = cells.map((c, at) => Math.max(least[at] ?? 0, px(c.style.width) || SHOWN));
  const left = room - sum(cells.map(around)), share = Math.max(0, Math.min(1, (left - sum(least)) / Math.max(1, sum(most) - sum(least))));
  return least.map((l, at) => l + ((most[at] ?? l) - l) * share);
}
/** What a cell has around its words: its padding, and its lines. */
function around(cell: HTMLTableCellElement): number {
  const s = getComputedStyle(cell);
  return px(s.paddingLeft) + px(s.paddingRight) + (px(s.borderLeftWidth) + px(s.borderRightWidth)) / (s.borderCollapse === "collapse" ? 2 : 1);
}
beforeEach(() => {
  window.localStorage.clear();
  room = 10_000;
  Object.assign(HTMLElement.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: () => true });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const table = this.closest("table"), cells = [...table?.rows[0]?.cells ?? []];
    const widths = table ? laidOut(table).map((w, at) => w + around(cells[at] as HTMLTableCellElement)) : [];
    const one = this instanceof HTMLTableCellElement;
    const left = one ? widths.slice(0, this.cellIndex).reduce((a, b) => a + b, 0) : 0;
    const width = one ? widths[this.cellIndex] ?? 0 : table ? widths.reduce((a, b) => a + b, 0) : room;
    return { left, right: left + width, width, top: 0, bottom: 20, height: 20, x: left, y: 0, toJSON: () => ({}) };
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.localStorage.clear(); });

const details = (...ids: string[]) => DETAILS.filter((d) => ids.includes(d.id));
const people: Person[] = [
  { id: "cand_1", name: "Dana Lim", values: { "[Expected salary notes]": "Open to talk", "[Notice period]": "2 months", "[Nationality]": "Malaysia" } },
  { id: "cand_2", name: "Arif Rahman", values: { "[Notice period]": "1 month" } },
];
const section = (html: string) => `<div data-candidate-summary="true">${html}</div>`;

/** Shows html in the message, and drags the right edge of the column headed so by that much. */
function drag(html: string, headed: string, by: number) {
  cleanup();
  const box = render(<RichEditor compact html={html} resetKey={0} onChange={vi.fn()} />).getByRole("textbox", { name: "Message" });
  const cell = screen.getByText(headed, { selector: "th" });
  const edge = cell.getBoundingClientRect().right;
  fireEvent.pointerDown(cell, { clientX: edge, button: 0, pointerId: 1 });
  fireEvent.pointerMove(box, { clientX: edge + by, pointerId: 1 });
  fireEvent.pointerUp(box, { clientX: edge + by, pointerId: 1 });
  return box;
}
/** Each column of a table: its heading, and the widths said in each of its cells, as a style and as Outlook's. */
function columns(html: string) {
  const table = new DOMParser().parseFromString(html, "text/html").querySelector("table");
  return Object.fromEntries([...table?.rows[0]?.cells ?? []].map((th, at) => [th.textContent,
    [...new Set([...table?.rows ?? []].map((r) => `${r.cells[at]?.style.width ?? ""}|${r.cells[at]?.getAttribute("width") ?? ""}`))].join()]));
}

it("keeps them by what each column shows, so a table with other details has those it shares", () => {
  const first = details("expectedNotes", "noticePeriod", "remark");
  expect(columns(tableHtml(people, first, keptWidths())), "nothing kept yet").toEqual({ Candidate: "|", "Expected salary notes": "|", "Notice period": "|", Remark: "|" });
  drag(section(tableHtml(people, first)), "Remark", 260);
  const width = (px: number) => `${String(px)}px|${String(px)}`;
  expect(columns(tableHtml(people, first, keptWidths()))).toEqual({
    Candidate: width(SHOWN), "Expected salary notes": width(SHOWN), "Notice period": width(SHOWN), Remark: width(SHOWN + 260) });
  // Nationality was not in it: as wide as its words need. Notice period, dragged again in this one, is as it was last.
  const other = details("noticePeriod", "nationality", "remark");
  expect(columns(tableHtml(people, other, keptWidths()))).toEqual({
    Candidate: width(SHOWN), "Notice period": width(SHOWN), Nationality: "|", Remark: width(SHOWN + 260) });
  drag(section(tableHtml(people, other, keptWidths())), "Notice period", -50);
  expect(columns(tableHtml(people, first, keptWidths()))).toEqual({
    Candidate: width(SHOWN), "Expected salary notes": width(SHOWN), "Notice period": width(SHOWN - 50), Remark: width(SHOWN + 260) });
  expect(tableHtml(people, first, { remark: 90 }), "Remark's least width gives way to the one it was given").not.toContain("140px");
});

const shown = (box: HTMLElement) => laidOut(box.querySelector("table") as HTMLTableElement).map(Math.round);

it("widens a column in a window too narrow for the table, the others as they were, and the next table is as wide", () => {
  room = 200; // four columns: each at its longest word, Remark at its least width, and still wider than the message
  const all = details("expectedNotes", "noticePeriod", "remark");
  const box = drag(section(tableHtml(people, all)), "Candidate", 40);
  expect(shown(box)).toEqual([WORD + 40, WORD, WORD, 140]);
  expect(keptWidths(), "not as narrow as a window made them").toEqual({ candidate: WORD + 40, expectedNotes: WORD, noticePeriod: WORD, remark: 140 });
  const next = () => section(tableHtml(people, all, keptWidths()));
  const put = () => {
    cleanup();
    const message = render(<RichEditor compact html="<p>Hi Mei,</p>" resetKey={0} inserting={{ id: 1, html: next(), managed: true }} onChange={vi.fn()} />);
    return shown(message.getByRole("textbox", { name: "Message" }));
  };
  expect(put()).toEqual([WORD + 40, WORD, WORD, 140]);
  expect(shown(drag(next(), "Notice period", 25)), "a second drag, in the next table").toEqual([WORD + 40, WORD, WORD + 25, 140]);
  room = 10_000;
  expect(put(), "and in the large window").toEqual([WORD + 40, WORD, WORD + 25, 140]);
});

it("lets the others give room while the table fits the message, down to their longest word", () => {
  const all = details("noticePeriod", "nationality");
  const cells = [...drag(section(tableHtml(people, all)), "Candidate", 0).querySelectorAll("th")];
  room = 3 * SHOWN + cells.map(around).reduce((a, b) => a + b, 0);
  const box = drag(section(tableHtml(people, all)), "Candidate", 60);
  expect(shown(box), "as wide as the message, as before").toEqual([SHOWN + 60, SHOWN - 30, SHOWN - 30]);
  expect(shown(drag(box.innerHTML, "Candidate", 60)), "also once their widths are set").toEqual([SHOWN + 120, SHOWN - 60, SHOWN - 60]);
  expect(shown(drag(box.innerHTML, "Candidate", 200)), "then the table gets wider").toEqual([SHOWN + 260, WORD, WORD]);
});

it("shows a draft opened again as wide as it was set, which the server took the least widths out of, but not a quoted table", () => {
  room = 200;
  const set = tableHtml(people, details("noticePeriod"), { candidate: 180, noticePeriod: 90 }).replace(/;min-width:\d+px/g, "");
  expect(shown(drag(section(set), "Candidate", 0))).toEqual([180, 90]);
  expect(shown(drag(set.replace(/ data-[a-z-]+="[^"]*"/g, ""), "Candidate", 0)), "without HyPlug's marks").toEqual([180, 90]);
  window.localStorage.clear();
  const quoted = drag(`<p>Hi</p><hr>${section(set)}`, "Candidate", 30);
  expect(quoted.querySelector("th")?.style.minWidth, "its column is widened too").toBe(`${String(shown(quoted)[0])}px`);
  expect(keptWidths(), "but that is no table put in here").toEqual({});
  expect(shown(drag(`<hr>${section(set)}`, "Notice period", 0)).reduce((a, b) => a + b, 0), "fitted to the message").toBeLessThan(200);
});

it("knows a column by its values where its heading was reworded, and leaves out one the writer added", () => {
  const html = tableHtml(people, details("expectedNotes", "noticePeriod", "remark"));
  const reworded = html.replace(">Candidate<", ">Name<").replace(">Expected salary notes<", ">Expected salary<")
    .replace(/<\/tr>/g, "<td>Mine</td></tr>").replace("<td>Mine</td>", "<th>Availability</th>");
  drag(section(reworded), "Expected salary", 80);
  expect(keptWidths()).toEqual({ candidate: SHOWN, expectedNotes: SHOWN + 80, noticePeriod: SHOWN, remark: SHOWN });
  // A field put in beside a name, or in a remark, does not make them that field's column.
  window.localStorage.clear();
  const place = '<span data-field="candidate.residence">Penang</span>';
  drag(section(html.replace("Dana Lim", `Dana Lim, ${place}`).replace("<br>", place)), "Remark", 80);
  expect(keptWidths()).toEqual({ candidate: SHOWN, expectedNotes: SHOWN, noticePeriod: SHOWN, remark: SHOWN + 80 });
});

it("keeps them from a draft opened again, which Outlook gives back without HyPlug's marks", () => {
  const plain = tableHtml(people, details("noticePeriod")).replace(/ data-[a-z-]+="[^"]*"/g, "");
  drag(plain, "Notice period", 30);
  expect(keptWidths()).toEqual({ candidate: SHOWN, noticePeriod: SHOWN + 30 });
});

it("keeps nothing of another table, nor of a click at an edge", () => {
  const box = drag(tableHtml(people, details("noticePeriod")).replace(">Candidate<", ">Client<"), "Notice period", 30);
  expect(box.querySelector("th")?.getAttribute("width"), "resized as ever").toBe(String(SHOWN));
  expect(keptWidths()).toEqual({});
  box.innerHTML = section(tableHtml(people, details("noticePeriod")));
  const cell = screen.getByText("Notice period");
  fireEvent.pointerDown(cell, { clientX: cell.getBoundingClientRect().right, button: 0, pointerId: 1 });
  fireEvent.pointerUp(box, { pointerId: 1 });
  expect(keptWidths()).toEqual({});
});

it("puts them in with Insert, and does without where what is kept cannot be read", async () => {
  window.localStorage.setItem("hiringplug.shortlist.layout", '"table"');
  window.localStorage.setItem("hiringplug.shortlist.details", '["noticePeriod","remark"]');
  const list = { personAt: (i: number) => people[i], knownAt: (i: number) => people[i], loading: false, error: null, snapshot: () => [] } as unknown as ReturnType<typeof useShortlist>;
  const put = async (kept: string) => {
    window.localStorage.setItem("hiringplug.shortlist.widths", kept);
    cleanup();
    const onInsert = vi.fn<(html: string) => void>();
    renderWithClient(<ShortlistPanel people={[{ candidateId: "cand_1", name: "Dana Lim" }, { candidateId: "cand_2", name: "Arif Rahman" }]} onPeople={vi.fn()} list={list}
      canSeeCvs={false} attachProfiles={false} onInsert={onInsert} />);
    fireEvent.click(screen.getByRole("button", { name: "Insert candidates into the message" }));
    await waitFor(() => { expect(onInsert).toHaveBeenCalledOnce(); });
    return columns(onInsert.mock.calls[0]?.[0] ?? "");
  };
  expect(await put('{"candidate":73,"remark":380}')).toEqual({ Candidate: "73px|73", "Notice period": "|", Remark: "380px|380" });
  for (const spoilt of ["{", "null", "7", '{"candidate":"73;x","remark":-1}']) {
    expect(await put(spoilt), spoilt).toEqual({ Candidate: "|", "Notice period": "|", Remark: "|" });
  }
});

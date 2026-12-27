import { describe, expect, it } from "vitest";

import { boxOf, findPlaces, letterWidths, moved, type Run, spansOf } from "./cvMarks";
import type { PdfPage } from "./pdfDoc";

const run = (str: string, more: Partial<Run> = {}): Run => ({ str, fontName: "f1", width: 100, transform: [12, 0, 0, 12, 50, 700], hasEOL: false, ...more });
const OPS = { setFont: 1, showText: 2 };
/** A page of A4 at 100 %, its runs, and the drawing orders that give the letters' widths. */
function page(runs: Run[], letters: Record<string, number> = {}): PdfPage {
  const glyphs = Object.entries(letters).map(([unicode, width]) => ({ unicode, width }));
  return {
    getTextContent: () => Promise.resolve({ items: runs }),
    getOperatorList: () => Promise.resolve({ fnArray: [OPS.setFont, OPS.showText], argsArray: [["f1", 12], [[...glyphs, -20, null]]] }),
    getViewport: ({ scale }: { scale: number }) => ({ scale, transform: [scale, 0, 0, -scale, 0, 842 * scale] }),
  } as unknown as PdfPage;
}

describe("the searched words on a CV's page", () => {
  it("are whole words, however they are written", () => {
    const found = spansOf([run("SAP FICO, Sap and sap: they disappear")], new Set(["sap"]));
    expect(found.map((f) => [f.word, f.spans])).toEqual([
      ["sap", [{ run: 0, from: 0, to: 3 }]], ["sap", [{ run: 0, from: 10, to: 13 }]], ["sap", [{ run: 0, from: 18, to: 21 }]],
    ]);
  });

  it("may go over two runs (part of it in bold), but not over two lines", () => {
    expect(spansOf([run("month-end re"), run("porting")], new Set(["reporting"]))[0]?.spans).toEqual([{ run: 0, from: 10, to: 12 }, { run: 1, from: 0, to: 7 }]);
    expect(spansOf([run("re", { hasEOL: true }), run("porting")], new Set(["reporting"]))).toEqual([]);
  });

  it("may hold other signs, as the server marked them, and come in reading order", () => {
    const found = spansOf([run("Java, C++ and node.js; ISO 9001, not c++11")], new Set(["node.js", "c++", "java", "9001"]));
    expect(found.map((f) => f.word)).toEqual(["java", "c++", "node.js", "9001"]);
  });

  it("are none when nothing was searched", () => { expect(spansOf([run("SAP")], new Set())).toEqual([]); });
});

describe("a word's box", () => {
  const view = { scale: 2, transform: [2, 0, 0, -2, 0, 1684] };
  it("stands at its letters, by the widths the PDF gives them", async () => {
    const widths = await letterWidths(page([], { i: 200, W: 800, n: 500 }), OPS);
    // "iWi": 200 + 800 + 200, 60 points wide: the W is 40 of them, 10 in.
    const box = boxOf(run("iWi", { width: 60 }), view, widths, 1, 2);
    expect(box.left).toBeCloseTo(2 * (50 + 10));
    expect(box.width).toBeCloseTo(2 * 40);
    expect(box.top).toBeCloseTo(1684 - 2 * 700 - 0.86 * 24);
    expect(box.height).toBeCloseTo(1.12 * 24);
  });

  it("shares the run evenly where the PDF gives no widths, and counts from the right in Hebrew and Arabic", () => {
    const even = boxOf(run("abcd", { width: 40 }), view, new Map(), 0, 1);
    expect([even.left, even.width]).toEqual([100, 20]);
    const right = boxOf(run("abcd", { width: 40, dir: "rtl" }), view, new Map(), 0, 1);
    expect([right.left, right.width]).toEqual([160, 20]);
  });

  it("stands up where its line is written up the side of the page", () => {
    const box = boxOf(run("abcd", { width: 40, transform: [0, 12, -12, 0, 50, 100] }), view, new Map(), 0, 2);
    expect(box.width).toBeCloseTo(1.12 * 24);
    expect(box.height).toBeCloseTo(40);
    expect(box.top).toBeCloseTo(1684 - 2 * 100 - 40);
  });

  it("puts one change of place after the other", () => {
    expect(moved([2, 0, 0, 2, 10, 20], [1, 0, 0, 1, 5, 6])).toEqual([2, 0, 0, 2, 20, 32]);
  });
});

describe("the places of the words in the whole CV", () => {
  const still = () => true;
  it("go through its pages one after another", async () => {
    const { places, written } = await findPlaces([page([run("SAP and SST")]), page([run("Nothing here")]), page([run("More SST")])], new Set(["sap", "sst"]), OPS, 96 / 72, still);
    expect(places.map((p) => [p.page, p.word, p.boxes.length])).toEqual([[0, "sap", 1], [0, "sst", 1], [2, "sst", 1]]);
    expect(written).toBe(true);
  });

  it("says that a scan holds no words at all", async () => {
    expect(await findPlaces([page([]), page([run(" ")])], new Set(["sap"]), OPS, 96 / 72, still)).toEqual({ places: [], written: false });
  });

  it("stops looking once the CV is no longer shown", async () => {
    let looks = 0;
    const { places } = await findPlaces([page([run("SAP")]), page([run("SAP")])], new Set(["sap"]), OPS, 96 / 72, () => { looks += 1; return looks < 3; });
    expect(places).toHaveLength(1);
  });
});

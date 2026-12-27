// The searched words marked on a CV's own pages: where each one stands, as
// boxes at the letters. The words are those the server found in the CV
// (documents' highlights), so what is marked is what the search matched. The
// letters' places come from the widths the PDF itself gives them: the
// browser's own letters on top would be up to a letter off.
import type { PdfPage } from "./pdfDoc";

/** A run of letters on a page, as the library reads them. */
export type Run = { str: string; fontName: string; width: number; transform: number[]; hasEOL: boolean; dir?: string };
/** A part of a run: its letters from `from` up to `to`. */
export type Span = { run: number; from: number; to: number };
/** A box on a page at 100 %, in pixels from its top left corner. */
export type Box = { left: number; top: number; width: number; height: number };
/** One marked word: on which page, and its boxes there (two when it goes over two runs). */
export type Place = { page: number; word: string; boxes: Box[] };

const LETTER = /[\p{L}\p{N}\p{M}]/u;

/**
 * Where the words stand in a page's runs, in reading order: whole words only
 * ("sap" is not marked inside "disappear"), however they are written (SAP,
 * Sap), also one that goes over two runs (part of it in bold).
 */
export function spansOf(runs: readonly Run[], words: ReadonlySet<string>): { word: string; spans: Span[] }[] {
  if (words.size === 0) return [];
  let text = "";
  const starts = runs.map((r) => { const at = text.length; text += r.str + (r.hasEOL ? "\n" : ""); return at; });
  const out: { word: string; spans: Span[] }[] = [];
  for (const m of text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    const word = m[0].toLowerCase();
    if (words.has(word)) out.push({ word, spans: within(runs, starts, m.index, m.index + m[0].length) });
  }
  // A word written with other signs in it, as the server marked it (C++, node.js): looked for as it is.
  for (const w of words) {
    if (!/[^\p{L}\p{N}\p{M}]/u.test(w)) continue;
    const lower = text.toLowerCase();
    for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + w.length)) {
      if (!LETTER.test(text[i - 1] ?? " ") && !LETTER.test(text[i + w.length] ?? " ")) out.push({ word: w, spans: within(runs, starts, i, i + w.length) });
    }
  }
  const order = (s: Span[]) => (starts[s[0]?.run ?? 0] ?? 0) + (s[0]?.from ?? 0);
  return out.sort((a, b) => order(a.spans) - order(b.spans));
}

/** The parts of the runs between two places of the page's text. */
function within(runs: readonly Run[], starts: readonly number[], from: number, to: number): Span[] {
  return runs.flatMap((r, run) => {
    const at = starts[run] ?? 0;
    const span = { run, from: Math.max(0, from - at), to: Math.min(r.str.length, to - at) };
    return span.to > span.from ? [span] : [];
  });
}

/** Each font's letters and how wide the PDF says they are. */
export type Widths = ReadonlyMap<string, ReadonlyMap<string, number>>;

/** Reads the letters' widths off the page's own drawing orders. */
export async function letterWidths(page: PdfPage, ops: { setFont: number; showText: number }): Promise<Widths> {
  const list = await page.getOperatorList();
  const fonts = new Map<string, Map<string, number>>();
  let font: Map<string, number> | undefined;
  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i] as unknown[] | null;
    if (fn === ops.setFont) {
      const name = String(args?.[0]);
      font = fonts.get(name) ?? new Map<string, number>();
      fonts.set(name, font);
    } else if (fn === ops.showText && font) {
      for (const g of (args?.[0] ?? []) as ({ unicode?: string; width?: number } | number | null)[]) {
        if (g && typeof g === "object" && g.unicode && typeof g.width === "number") font.set(g.unicode, g.width / g.unicode.length);
      }
    }
  });
  return fonts;
}

/** A 2D change of place as the PDF gives it: [a b c d e f]. */
type Move = readonly number[];
const n = (m: Move, i: number) => m[i] ?? 0;
/** First `inner`, then `outer`. */
export function moved(outer: Move, inner: Move): number[] {
  return [
    n(outer, 0) * n(inner, 0) + n(outer, 2) * n(inner, 1), n(outer, 1) * n(inner, 0) + n(outer, 3) * n(inner, 1),
    n(outer, 0) * n(inner, 2) + n(outer, 2) * n(inner, 3), n(outer, 1) * n(inner, 2) + n(outer, 3) * n(inner, 3),
    n(outer, 0) * n(inner, 4) + n(outer, 2) * n(inner, 5) + n(outer, 4), n(outer, 1) * n(inner, 4) + n(outer, 3) * n(inner, 5) + n(outer, 5),
  ];
}

/** The box around some letters of a run, on the page at 100 % (view: the page's own scale and its transform). */
export function boxOf(run: Run, view: { scale: number; transform: Move }, widths: Widths, from: number, to: number): Box {
  const known = widths.get(run.fontName);
  const usual = known?.get("n") ?? 500;
  const each = Array.from({ length: run.str.length }, (_, i) => known?.get(run.str[i] ?? "") ?? usual);
  const sum = (end: number) => each.slice(0, end).reduce((s, x) => s + x, 0);
  const all = sum(each.length) || 1;
  const long = run.width * view.scale;
  // Hebrew and Arabic run from right to left.
  const [a, b] = run.dir === "rtl" ? [all - sum(to), all - sum(from)] : [sum(from), sum(to)];
  const t = moved(view.transform, run.transform);
  const height = Math.hypot(n(t, 2), n(t, 3)) || 1;
  const wide = Math.hypot(n(t, 0), n(t, 1)) || 1;
  // Along the line, and up from it: a line written up the side of the page is boxed as it stands.
  const along = [n(t, 0) / wide, n(t, 1) / wide], up = [n(t, 2) / height, n(t, 3) / height];
  const corners = [[(long * a) / all, 0.86 * height], [(long * b) / all, 0.86 * height], [(long * a) / all, -0.26 * height], [(long * b) / all, -0.26 * height]]
    .map(([x = 0, y = 0]) => ({ x: n(t, 4) + n(along, 0) * x + n(up, 0) * y, y: n(t, 5) + n(along, 1) * x + n(up, 1) * y }));
  const left = Math.min(...corners.map((c) => c.x)), top = Math.min(...corners.map((c) => c.y));
  return { left, top, width: Math.max(...corners.map((c) => c.x)) - left, height: Math.max(...corners.map((c) => c.y)) - top };
}

/** Every place of the words in the CV, page by page, and whether its pages hold any words at all (a scan holds none). */
export async function findPlaces(pages: readonly PdfPage[], words: ReadonlySet<string>, ops: { setFont: number; showText: number },
  perPoint: number, still: () => boolean): Promise<{ places: Place[]; written: boolean }> {
  const places: Place[] = [];
  let written = false;
  for (const [at, page] of pages.entries()) {
    const content = await page.getTextContent();
    if (!still()) break;
    const runs = content.items.flatMap((item) => ("str" in item ? [item as Run] : []));
    written ||= runs.some((r) => r.str.trim() !== "");
    const found = spansOf(runs, words);
    if (found.length === 0) continue;
    const widths = await letterWidths(page, ops);
    if (!still()) break;
    const view = page.getViewport({ scale: perPoint });
    places.push(...found.map((f) => ({
      page: at, word: f.word,
      boxes: f.spans.flatMap((s) => { const run = runs[s.run]; return run ? [boxOf(run, view, widths, s.from, s.to)] : []; }),
    })));
  }
  return { places, written };
}

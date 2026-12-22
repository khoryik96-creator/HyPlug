// Which of the agency's companies a name means (1.256.0), for a client's
// benefits. Pure: unit tested; findBenefitsCompany.ts asks HyPlug for the
// companies.
import type { Named } from "./benefitsNames";
import { COUNTRY, LEGAL, wordKind } from "./ordinaryWords";

/** A company to put benefits in; detail: its city, or "the page you are on". */
export type Company = { id: string; name: string; detail?: string };

/** A name's words without its legal form, case, dots and accents, as HyPlug's own search for the same name has them. */
export const wordsOf = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w && !LEGAL.has(w));
/** "NORTHWIND TRADING SDN. BHD." is "northwind trading". */
export const coreOf = (name: string) => wordsOf(name).join(" ");

/** Whether two words are one with a slip of the keys: a letter more, less, other or swapped (two in a long word). */
export function slipped(a: string, b: string): boolean {
  const most = Math.min(a.length, b.length) >= 9 ? 2 : Math.min(a.length, b.length) >= 5 ? 1 : 0;
  if (most === 0 || Math.abs(a.length - b.length) > most) return a === b;
  let before: number[] = [], row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, (before[j - 2] ?? 0) + 1);
      next.push(d);
    }
    before = row;
    row = next;
  }
  return (row[b.length] ?? 9) <= most;
}

/**
 * How well a name fits a company: the same but for its legal form, a part of
 * its name, the same with a slip, only alike (a word in common), or only the
 * beginning of a word of it.
 */
export type Fit = "same" | "part" | "slip" | "alike" | "begins";
const withoutCountry = (ws: string[]) => { const kept = ws.filter((w) => !COUNTRY.has(w)); return kept.length > 0 ? kept : ws; };

/**
 * Every word of the name must be the company's: "Contoh Dental" is not
 * Contoh Logistik, and "Contoso Medical" is Contoso Medical Centre, not
 * Contoso. "Blue Water" is Bluewater, and "Northwind Malaysia" Northwind.
 */
export function fit(name: string, company: string): Fit | null {
  const said = withoutCountry(wordsOf(name)), has = wordsOf(company);
  if (said.length === 0 || has.length === 0) return null;
  if (wordsOf(name).join("") === has.join("") || said.join("") === withoutCountry(has).join("")) return "same";
  const own = said.map((w) => wordKind(w) === "own" || /\d/.test(w));
  let slips = 0, hits = 0, missed = 0;
  for (let i = 0; i < said.length; i++) {
    const w = said[i] ?? "", two = w + (said[i + 1] ?? "");
    if (has.includes(w)) { if (own[i]) hits++; continue; }
    if (i + 1 < said.length && has.some((h) => h === two || slipped(two, h))) { if (!has.includes(two)) slips++; hits++; i++; continue; }
    if (has.some((h) => slipped(w, h) || (i > 0 && w.length >= 3 && h.startsWith(w)))) { slips++; if (own[i]) hits++; continue; }
    missed++;
  }
  // A name of common words only ("Medical Centre") must be the whole of the company's.
  if (hits === 0) return own.some((o, i) => o && has.some((h) => h.startsWith(said[i] ?? "") && (said[i] ?? "").length >= 3)) ? "begins" : null;
  return missed > 0 ? "alike" : slips > 0 ? "slip" : "part";
}

/** The companies a name may mean, the one picked if it is plain, and whether they fit it (sure) or are only alike. */
export type Match = { choices: Company[]; picked: string | null; sure: boolean };

const once = (cs: Company[]) => cs.filter((c, i) => cs.findIndex((d) => d.id === c.id) === i).slice(0, 5);

/**
 * The company a name means among those HyPlug found for it. The best fit
 * wins: one is picked, several are a choice (the page's own is picked when
 * among them). A name in passing must be spelt as the company's, and an
 * everyday word must be the whole of it ("for Pick" is Pick, "for sales" is
 * no Salesfolk). Anything looser is shown, never picked.
 */
export function pickCompany(name: Named, found: Company[], page?: Company): Match {
  const all = once(found).map((c) => ({ c, f: fit(name.name, c.name) }));
  const of = (f: Fit) => all.filter((x) => x.f === f).map((x) => x.c);
  const same = of("same"), part = name.exact ? [] : of("part"), slip = name.exact || name.cue === "by" ? [] : of("slip");
  const best = [same, part, slip].find((cs) => cs.length > 0);
  if (best) {
    return { choices: same.length > 0 ? [...same, ...part] : best, picked: (best.length === 1 ? best[0] : chosenBy(name.name, best) ?? best.find((c) => c.id === page?.id))?.id ?? null, sure: true };
  }
  return { choices: name.exact ? [] : [...of("alike"), ...(name.cue === "by" ? [] : of("begins"))], picked: null, sure: false };
}

/** The one of the card's companies some words mean, by its name or its city: "the Singapore one". */
export function chosenBy(words: string, choices: Company[]): Company | undefined {
  const said = wordsOf(words), which = (cs: Company[]) => (cs.length === 1 ? cs[0] : undefined);
  if (said.length === 0) return undefined;
  return which(choices.filter((c) => fit(words, c.name) === "same")) ?? which(choices.filter((c) => { const has = wordsOf(`${c.name} ${c.detail ?? ""}`); return said.every((w) => has.includes(w)); }));
}

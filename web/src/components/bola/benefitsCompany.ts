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

/**
 * Whether two words are one but for a slip of the keys. "typo": a letter
 * more, less or swapped with the next ("Nothwind"). "other": another letter,
 * or two slips in a long word, as likely another name ("Contosa" is not
 * Contoso, nor Southwind Northwind). Null: neither.
 */
export function slipped(a: string, b: string): "typo" | "other" | null {
  const most = Math.min(a.length, b.length) >= 9 ? 2 : Math.min(a.length, b.length) >= 5 ? 1 : 0;
  if (a === b) return "typo";
  if (most === 0 || Math.abs(a.length - b.length) > most) return null;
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
  const slips = row[b.length] ?? 9, swapped = a.length === b.length && Array.from(a).sort().join("") === Array.from(b).sort().join("");
  return slips === 1 && (a.length !== b.length || swapped) ? "typo" : slips <= most ? "other" : null;
}

/**
 * How well a name fits a company: the same but for its legal form, a part of
 * its name, the same with a slip, one or two letters other, the same in
 * another country, only alike (a word in common), or only the beginning of a
 * word of it.
 */
export type Fit = "same" | "part" | "slip" | "other" | "abroad" | "alike" | "begins";
const LANDS: [RegExp, string][] = [[/^(?:malaysia|m|my|sdn|bhd|berhad)$/, "my"], [/^(?:singapore|sg|pte)$/, "sg"], [/^(?:hong|kong)$/, "hk"]];
/** The country a name says its company is in, by its words or its legal form: "Northwind (M)", "Northwind Pte Ltd"; "" for none. */
function countryOf(name: string): string {
  const ws = name.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean), land = (w: string) => LANDS.find(([re]) => re.test(w))?.[1] ?? w;
  return ws.filter((w) => COUNTRY.has(w)).map(land)[0] ?? ws.map(land).find((l) => l === "my" || l === "sg") ?? "";
}
const withoutCountry = (ws: string[]) => { const kept = ws.filter((w) => !COUNTRY.has(w)); return kept.length > 0 ? kept : ws; };

/**
 * Every word of the name must be the company's: "Contoh Dental" is not
 * Contoh Logistik, and "Contoso Medical" is Contoso Medical Centre, not
 * Contoso. "Blue Water" is Bluewater, and "Northwind Malaysia" Northwind,
 * but "Northwind Singapore" is not Northwind Sdn Bhd.
 */
export function fit(name: string, company: string): Fit | null {
  const how = fitted(name, company), a = countryOf(name), b = countryOf(company);
  return how && how !== "alike" && how !== "begins" && a && b && a !== b ? "abroad" : how;
}
function fitted(name: string, company: string): Fit | null {
  const said = withoutCountry(wordsOf(name)), has = wordsOf(company);
  if (said.length === 0 || has.length === 0) return null;
  if (wordsOf(name).join("") === has.join("") || said.join("") === withoutCountry(has).join("")) return "same";
  const own = said.map((w) => wordKind(w) === "own" || /\d/.test(w));
  let slips = 0, hits = 0, missed = 0, others = 0;
  for (let i = 0; i < said.length; i++) {
    const w = said[i] ?? "", two = w + (said[i + 1] ?? "");
    if (has.includes(w)) { if (own[i]) hits++; continue; }
    const both = i + 1 < said.length ? has.map((h) => slipped(two, h)).filter(Boolean) : [];
    if (both.length > 0) { if (!has.includes(two)) { if (both.includes("typo")) slips++; else others++; } hits++; i++; continue; }
    const near = has.map((h) => (i > 0 && w.length >= 3 && h.startsWith(w) ? "typo" : slipped(w, h))).filter(Boolean);
    if (near.length > 0) { if (near.includes("typo")) slips++; else others++; if (own[i]) hits++; continue; }
    missed++;
  }
  // A name of common words only ("Medical Centre") must be the whole of the company's.
  if (hits === 0) return own.some((o, i) => o && has.some((h) => h.startsWith(said[i] ?? "") && (said[i] ?? "").length >= 3)) ? "begins" : null;
  return missed > 0 ? "alike" : others > 0 ? "other" : slips > 0 ? "slip" : "part";
}

/** The companies a name may mean, the one picked if it is plain, whether they fit it (sure) or are only alike, and whether the one picked is spelt otherwise (slip). */
export type Match = { choices: Company[]; picked: string | null; sure: boolean; slip?: true };

/** Each company once. */
export const once = (cs: Company[]) => cs.filter((c, i) => cs.findIndex((d) => d.id === c.id) === i);
/** The companies the card shows: at most five, the one picked among them. */
const shown = (cs: Company[], picked?: Company) => { const five = cs.slice(0, 5); return picked && !five.includes(picked) ? [picked, ...five.slice(0, 4)] : five; };

/**
 * The company a name means among those HyPlug found for it. The best fit
 * wins: one is picked, several are a choice (the page's own is picked when
 * among them). A name in passing must be spelt as the company's, and an
 * everyday word must be the whole of it ("for Pick" is Pick, "for sales" is
 * no Salesfolk). Anything looser is shown, never picked: another letter, or
 * the same name in another country, may be another company.
 */
export function pickCompany(name: Named, found: Company[], page?: Company): Match {
  const all = once(found).map((c) => ({ c, f: fit(name.name, c.name) }));
  const of = (...fs: Fit[]) => fs.flatMap((f) => all.filter((x) => x.f === f).map((x) => x.c));
  const same = of("same"), part = name.exact ? [] : of("part"), loose = name.exact || name.cue === "by" ? [] : of("other"), slip = name.exact || name.cue === "by" ? [] : of("slip");
  const best = [same, part, slip].find((cs) => cs.length > 0), abroad = name.exact ? [] : of("abroad");
  if (best) {
    const isSlip = best === slip, among = isSlip ? [...slip, ...loose] : best;
    const picked = among.length === 1 ? among[0] : chosenBy(name.name, among) ?? among.find((c) => c.id === page?.id);
    return { choices: shown([...(same.length > 0 ? [...same, ...part] : among), ...abroad], picked), picked: picked?.id ?? null, sure: true, ...(isSlip && picked ? { slip: true as const } : {}) };
  }
  return { choices: name.exact ? [] : shown([...loose, ...abroad, ...of("alike"), ...(name.cue === "by" ? [] : of("begins"))]), picked: null, sure: false };
}

/** The one of the card's companies some words mean, by its name or its city: "the Singapore one". */
export function chosenBy(words: string, choices: Company[]): Company | undefined {
  const said = wordsOf(words), which = (cs: Company[]) => (cs.length === 1 ? cs[0] : undefined);
  if (said.length === 0) return undefined;
  return which(choices.filter((c) => fit(words, c.name) === "same")) ?? which(choices.filter((c) => { const has = wordsOf(`${c.name} ${c.detail ?? ""}`); return said.every((w) => has.includes(w)); }));
}

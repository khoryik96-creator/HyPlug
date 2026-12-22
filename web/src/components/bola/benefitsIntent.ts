// Bola reads a client's benefits (1.249.0): what was pasted or dropped, and
// whether the recruiter means it for a client's Benefits section. Pure: unit
// tested.
import type { Schemas } from "../../api/client";

export type Reading = Schemas["CompanyBenefitsReading"];

/** The most pasted text Bola reads at once (the server's limit too). */
export const PASTE_MAX = 60000;

/** A paste long enough to be a document, not a question: held beside the box (it may be longer than a question may be). */
export function isPastedBlock(text: string): boolean {
  const t = text.trim();
  const lines = t.split(/\r?\n/).filter((l) => l.trim()).length;
  return t.length >= 300 || (lines >= 3 && t.length >= 80);
}

const BENEFIT_WORDS = [
  /\bannual leave\b/, /\b(?:medical|outpatient|hospitali[sz]ation|insurance|clinic)\b/, /\b(?:dental|optical)\b/,
  /\bbonus\b/, /\ballowances?\b/, /\b(?:maternity|paternity|compassionate|birthday) leave\b/, /\bbenefits?\b/,
  /\b(?:epf|socso|kwsp|perkeso)\b/, /\b(?:working hours|work from home|hybrid)\b/, /\b(?:commission|gratuity|esos)\b/,
  /\b(?:background|reference) checks?\b/, /\bpayslips?\b/,
];

/** Whether a text reads like a client's benefits: two kinds of benefit words or more. */
export function looksLikeBenefits(text: string): boolean {
  const t = text.toLowerCase();
  return BENEFIT_WORDS.filter((w) => w.test(t)).length >= 2;
}

/** Whether the words ask for a client's benefits to be filled ("fill these benefits", "put this in Northwind's perks"). */
export const asksForBenefits = (words: string) => /\b(?:benefits?|perks?)\b/i.test(words);

const FILLER = new Set(("fill fill-in in into onto to for with from the these this that those them it its of as and up out please pls kindly " +
  "can could would you me my our help put add read parse save update section company client company's client's " +
  "benefit benefits perks perk page form here below above").split(" "));

/** The client the words name, if any ("fill Northwind's benefits with this" → "Northwind"); "" when none. */
export function namedClient(words: string): string {
  const kept = words.replace(/[’']s\b/gi, "").replace(/[^\p{L}\p{N}&.\- ]+/gu, " ").split(/\s+/)
    .filter((w) => w && !FILLER.has(w.toLowerCase().replace(/\.+$/, "")));
  return kept.join(" ").replace(/[.]+$/, "").trim();
}

export type Intent = "read" | "ask" | "none";

/**
 * What to do with what was pasted (text) and the words typed with it: read
 * it as benefits (the words ask for benefits), ask once (no words at all, and
 * it reads like benefits), or nothing: words that are not a benefits request
 * ("find candidates for this job") are a question for Bola, with the paste.
 */
export function benefitsIntent(words: string, text: string): Intent {
  if (asksForBenefits(words)) return "read";
  return words.trim() === "" && looksLikeBenefits(text) ? "ask" : "none";
}

/** "Found 9 of 18 items for Northwind Trading Sdn Bhd". */
export const foundWords = (r: Pick<Reading, "found" | "items">, company: string) =>
  r.found === 0 ? `Found nothing to fill for ${company}` : `Found ${String(r.found)} of ${String(r.items)} items for ${company}`;

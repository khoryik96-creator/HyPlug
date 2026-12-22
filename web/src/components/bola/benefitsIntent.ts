// Bola reads a client's benefits (1.249.0): when a paste is held beside the
// box, and what was found. Whether a text is benefits is told in
// benefitsSpot.ts, and for which company in benefitsCompany.ts. Pure: unit
// tested.
import type { Schemas } from "../../api/client";

export type Reading = Schemas["CompanyBenefitsReading"];

/** The most pasted text Bola reads at once (the server's limit too). */
export const PASTE_MAX = 20000;

/** A paste long enough to be a document, not a question: held beside the box (it may be longer than a question may be). */
export function isPastedBlock(text: string): boolean {
  const t = text.trim();
  const lines = t.split(/\r?\n/).filter((l) => l.trim()).length;
  return t.length >= 300 || (lines >= 3 && t.length >= 80);
}

/** "Found 9 of 18 items for Northwind Trading Sdn Bhd". */
export const foundWords = (r: Pick<Reading, "found" | "items">, company: string) =>
  r.found === 0 ? `Found nothing to fill for ${company}` : `Found ${String(r.found)} of ${String(r.items)} items for ${company}`;

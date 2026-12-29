// What Bola read of a client's terms of business (1.270.0), laid over the
// Terms form for the recruiter to review: the rates read take the place of
// those saved, what the document does not say keeps what was saved, and each
// field Bola changed is marked. Nothing is saved until the recruiter presses
// Save terms. Pure: unit tested.
import type { Schemas } from "../api/client";
import { formatDay } from "../labels";
import type { Mark } from "./benefitsFill";
import { guaranteeLabel, rangeLabel, rowFromTier, type Tier, type TierRow } from "./termsTiers";

type Reading = Schemas["CompanyTermsReading"];
type Terms = Schemas["CompanyTerms"];
const NOTES_MAX = 2000;

/** A rate's fields Bola filled in, as the form's row names them (guarantee: with its unit). */
export type RowMarks = Partial<Record<"from" | "below" | "fee" | "guarantee" | "payment" | "remarks", true>>;
export type TermsFill = {
  rows: TierRow[]; marks: RowMarks[]; currency: string; signedOn: string; notes: string;
  /** The rates saved before, a line each, when the read ones take their place. */
  was: string[];
  changed: { currency?: Mark; signedOn?: Mark; notes?: Mark };
  /** The notes Bola read alone, to keep in the place of those that were there. */
  readNotes: string;
  /** How many fields Bola changed; 0: all it read is saved already. */
  count: number;
};

const FIELDS = { from: "salaryFrom", below: "salaryBelow", fee: "feePercent", guarantee: "guaranteeDays", payment: "paymentTermsDays", remarks: "remarks" } as const;
type Field = keyof typeof FIELDS;
const same = (a: string | number | null, b: string | number | null) =>
  a === b || (a !== null && b !== null && a !== "" && b !== "" && Number(a) === Number(b)); // "18.00" is "18"
const sameRange = (a: Tier, b: Tier) => same(a.salaryFrom, b.salaryFrom) && same(a.salaryBelow, b.salaryBelow);
const linesOf = (notes: string | null) => (notes ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
/** A line to compare: without its bullet, its capital letters and the full stop at its end. */
const plain = (line: string) => line.toLowerCase().replace(/^[-–—•*·▪\s]+|[\s.;,]+$/g, "").replace(/\s+/g, " ");
/** The notes read, under those there (a line that is there already is not said twice), and how many had no room: none is cut in two. */
function notesUnder(had: string, read: string[]): { notes: string; left: number } {
  const there = new Set(linesOf(had).map(plain));
  let notes = had, left = 0;
  for (const line of read.filter((l) => !there.has(plain(l)))) {
    const next = notes ? `${notes}\n${line}` : line;
    if (next.length <= NOTES_MAX) notes = next;
    else left++;
  }
  return { notes, left };
}
/** What every saved rate has alike, for a field the document says nothing of. */
function alike(saved: Tier[], k: "guaranteeDays" | "paymentTermsDays"): number | null {
  const first = saved[0]?.[k] ?? null;
  return saved.every((t) => t[k] === first) ? first : null;
}

/** "Below RM 60,000: 18%, 3 months, 30 days". */
export function rateWords(t: Tier, currency: string): string {
  const said = [t.feePercent && `${String(Number(t.feePercent))}%`, t.guaranteeDays !== null && `${guaranteeLabel(t.guaranteeDays)} guarantee`,
    t.paymentTermsDays !== null && `${String(t.paymentTermsDays)} days to pay`].filter(Boolean);
  return `${rangeLabel(t, currency)}: ${said.join(", ") || "nothing set"}`;
}

export function fillTerms(reading: Reading, terms: Terms): TermsFill {
  const saved = terms.tiers;
  const tiers = reading.tiers.map((read): Tier => {
    const before = saved.find((t) => sameRange(t, read));
    return {
      ...read,
      feePercent: read.feePercent ?? before?.feePercent ?? null,
      guaranteeDays: read.guaranteeDays ?? before?.guaranteeDays ?? alike(saved, "guaranteeDays"),
      paymentTermsDays: read.paymentTermsDays ?? before?.paymentTermsDays ?? alike(saved, "paymentTermsDays"),
      remarks: read.remarks ?? before?.remarks ?? null,
    };
  });
  const marks = reading.tiers.map((read): RowMarks => {
    const before = saved.find((t) => sameRange(t, read));
    const out: RowMarks = {};
    for (const field of Object.keys(FIELDS) as Field[]) {
      const k = FIELDS[field];
      if (read[k] !== null && !(before && same(before[k], read[k]))) out[field] = true;
    }
    return out;
  });
  const gone = saved.some((t) => !tiers.some((r) => sameRange(r, t))); // a saved rate the document does not have
  const fields = marks.reduce((n, m) => n + Object.keys(m).length, 0);
  const changed: TermsFill["changed"] = {};
  const currency = reading.salaryCurrency ?? terms.salaryCurrency;
  if (currency !== terms.salaryCurrency) changed.currency = { was: terms.version === 0 ? null : terms.salaryCurrency };
  const signedOn = reading.signedOn ?? terms.signedOn ?? "";
  if (signedOn !== (terms.signedOn ?? "")) changed.signedOn = { was: terms.signedOn ? formatDay(terms.signedOn) : null };
  // The notes read are added under those the recruiter has, never in their place.
  const had = terms.notes?.trim() ?? "", read = linesOf(reading.notes);
  const { notes, left } = notesUnder(had, read);
  if (notes !== had || left > 0) changed.notes = had ? { was: had, added: true, ...(left > 0 && { left }) } : { was: null };
  const rates = tiers.length > 0 && (fields > 0 || gone);
  return {
    rows: (tiers.length > 0 ? tiers : saved).map(rowFromTier), marks: tiers.length > 0 ? marks : [],
    currency, signedOn, notes, changed, readNotes: read.join("\n"),
    was: rates ? saved.map((t) => rateWords(t, terms.salaryCurrency)) : [],
    count: fields + Object.keys(changed).length + (rates && fields === 0 ? 1 : 0),
  };
}

/** What Bola read, a line each, for its answer: the rates, then the rest. */
export function readWords(r: Reading): string[] {
  return [
    ...r.tiers.map((t) => rateWords(t, r.salaryCurrency ?? "MYR")),
    ...(r.signedOn ? [`Signed ${formatDay(r.signedOn)}`] : []),
    ...(r.notes ? r.notes.split("\n") : []),
  ];
}

/** "Found 3 rates for Northwind Trading"; what else was found when there is no rate. */
export function foundTerms(r: Reading, company: string): string {
  const n = r.tiers.length;
  if (n > 0) return `Found ${n === 1 ? "1 rate" : `${String(n)} rates`} for ${company}`;
  const rest = [r.signedOn !== null && "the date it was signed", r.notes && "its conditions"].filter(Boolean).join(" and ");
  return rest ? `Found no rates for ${company}, only ${rest}` : `Found no terms of business for ${company}`;
}
/** Whether there is anything to put in the form. */
export const anyTerms = (r: Reading) => r.tiers.length > 0 || r.signedOn !== null || !!r.notes;

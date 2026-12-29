// What Bola read of a client's benefits (1.249.0), laid over the Benefits
// form's rows for the recruiter to review: an item Bola found something for
// takes it, an item it did not find keeps what it had, and each changed field
// is marked with what it said before. Nothing is saved until the recruiter
// presses Save. Pure: unit tested.
import type { Schemas } from "../api/client";
import type { Benefit, Row, Step } from "./benefitRows";

type Reading = Schemas["CompanyBenefitsReading"];

/** A field Bola changed: what it said before (null when it was empty). */
export type Mark = {
  was: string | null;
  /** What it said before is still there, with what Bola read under it (and how many lines of that did not fit). */
  added?: true; left?: number;
  /** Unchanged, beside a value Bola changed: the text read says nothing for it, so it may be out of date (1.298.0). */
  kept?: true;
};
/** Changed fields by id: "b:<key>:value", "b:<key>:remarks", "p:<key>:applies", "p:<key>:remarks". */
export type Marks = Record<string, Mark>;

const lower = (s: string) => s.trim().toLowerCase();
/** The same facts, however they stand apart: by "; ", or a line each, with a capital letter, as Bola writes them since 1.298.0. */
const sameFacts = (a: string | null | undefined, b: string | null | undefined) => {
  const [x, y] = [a, b].map((s) => lower((s ?? "").split(/;\s+|\s*\n\s*/).join("; ")));
  return x === y;
};
const has = (s: string | null | undefined) => (s ?? "").trim() !== "";
/** The mark as its field stands now: what was still there and is taken away reads as what it said before. */
export const markNow = (mark: Mark | undefined, now: string): Mark | undefined => (mark?.kept && !has(now) ? { was: mark.was } : mark);
const APPLIES_WORD = (a: boolean | null | undefined) => (a === true ? "Yes" : a === false ? "No" : null);

/** A benefit's value as one line: its value, or its values by grade. */
export function valueWords(b: Pick<Benefit, "value" | "byGrade">): string | null {
  const byGrade = b.byGrade ?? [];
  if (byGrade.length > 0) return byGrade.map((g) => `${g.grade}: ${g.value}`).join(" · ");
  return b.value ?? null;
}

/**
 * The values per grade with what Bola read laid over what was saved: a
 * grade the text does not name keeps its saved value (or the saved flat
 * value, which was every grade's), in the grades' order.
 */
function overGrades(saved: Pick<Benefit, "value" | "byGrade">, read: { grade: string; value: string }[], grades: string[],
  spelt: (g: string) => string): { grade: string; value: string }[] {
  const values = new Map<string, { grade: string; value: string }>();
  const savedByGrade = saved.byGrade ?? [];
  if (savedByGrade.length > 0) for (const g of savedByGrade) values.set(lower(g.grade), { grade: g.grade, value: g.value });
  else if (saved.value?.trim()) for (const g of grades) values.set(lower(g), { grade: g, value: saved.value });
  for (const g of read) values.set(lower(g.grade), { grade: spelt(g.grade), value: g.value });
  const order = grades.map(lower);
  return [...values.entries()].sort(([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)).map(([, v]) => v);
}

export function fillFrom(reading: Reading, savedGrades: string[], benefits: Row<Benefit>[], steps: Row<Step>[]):
  { grades: string[]; benefits: Row<Benefit>[]; steps: Row<Step>[]; marks: Marks } {
  const grades = [...savedGrades];
  for (const g of reading.grades) {
    if (grades.length < 12 && !grades.some((x) => lower(x) === lower(g))) grades.push(g);
  }
  const spelt = (g: string) => grades.find((x) => lower(x) === lower(g)) ?? g;
  const marks: Marks = {};
  const found = new Map(reading.benefits.map((b) => [b.key, b]));
  const outBenefits = benefits.map((row) => {
    const f = found.get(row.item.key);
    if (!f) return row;
    const item: Benefit = { ...row.item };
    const byGrade = (f.byGrade ?? []).length > 0 ? overGrades(row.item, f.byGrade ?? [], grades, spelt) : [];
    if (byGrade.length > 0 || has(f.value)) {
      const next = byGrade.length > 0 ? { value: null, byGrade } : { value: f.value ?? null, byGrade: [] };
      const was = valueWords(row.item);
      if (!sameFacts(was, valueWords(next))) {
        marks[`b:${item.key}:value`] = { was };
        Object.assign(item, next);
      }
    }
    if (f.remarks && has(f.remarks) && !sameFacts(f.remarks, row.item.remarks)) {
      marks[`b:${item.key}:remarks`] = { was: row.item.remarks ?? null };
      item.remarks = f.remarks;
    } else if (!has(f.remarks) && has(row.item.remarks) && marks[`b:${item.key}:value`]) {
      marks[`b:${item.key}:remarks`] = { was: row.item.remarks ?? null, kept: true };
    }
    return { ...row, item };
  });
  const foundSteps = new Map(reading.preOffer.map((s) => [s.key, s]));
  const outSteps = steps.map((row) => {
    const f = foundSteps.get(row.item.key);
    if (!f) return row;
    const item: Step = { ...row.item };
    if (f.applies != null && f.applies !== row.item.applies) {
      marks[`p:${item.key}:applies`] = { was: APPLIES_WORD(row.item.applies) };
      item.applies = f.applies;
    }
    if (f.remarks && has(f.remarks) && !sameFacts(f.remarks, row.item.remarks)) {
      marks[`p:${item.key}:remarks`] = { was: row.item.remarks ?? null };
      item.remarks = f.remarks;
    } else if (!has(f.remarks) && has(row.item.remarks) && marks[`p:${item.key}:applies`]) {
      marks[`p:${item.key}:remarks`] = { was: row.item.remarks ?? null, kept: true };
    }
    return { ...row, item };
  });
  return { grades, benefits: outBenefits, steps: outSteps, marks };
}

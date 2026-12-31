// Where a candidate's spoken call goes once sorted, besides the call's own
// sections, on the screening call and the update call alike: everything about
// pay goes to Salary notes (1.212.2: CS takes their pay now, ES any other pay
// talk), never among the notes, and what was said of the notice period to the
// other notes as "NP: …". The salary's figures and the notice buttons are
// left for the recruiter to fill in.
import { addTo, type SortedCall } from "./dictation/sortedCall";
import type { Option } from "./useFieldSettings";

export const CS = "current_salary";
export const ES = "expected_salary";
const NP = "notice_period";

/** What a call is sorted into: its sections, the salaries (when shown on the form) and the notice period. */
export function sortedInto(items: Option[], salaryShown: boolean): Option[] {
  return [
    ...items.map((i) => ({ key: i.key, label: i.label })),
    ...(salaryShown ? [{ key: CS, label: "CS (current salary: pay, allowances, bonus, increments)" },
      { key: ES, label: "ES (expected salary, and any other talk about pay: offers, negotiating, benefits)" }] : []),
    { key: NP, label: "NP (notice period)" },
  ].filter((s, i, all) => all.findIndex((t) => t.key === s.key) === i);
}

/** A sorted call's texts by the key of their section. */
export const bySection = (got: SortedCall | null) => new Map(got?.sections.map((s) => [s.key, s.text]));

/** The answers with a sorted call's texts under what they had. */
export function withSorted(answers: Record<string, string>, items: Option[], byKey: Map<string, string>): Record<string, string> {
  const next = { ...answers };
  for (const i of items) { const t = byKey.get(i.key); if (t) next[i.key] = addTo(next[i.key], t); }
  return next;
}

/** The salary notes with a sorted call's talk about pay under what they had. */
export function withPayTalk(salaryNotes: string | undefined, byKey: Map<string, string>): string | undefined {
  const pay = ([[CS, "CS"], [ES, "ES"]] as const).flatMap(([key, tag]) => { const t = byKey.get(key)?.trim(); return t ? [`${tag}: ${t}`] : []; });
  return pay.length > 0 ? pay.reduce((all, t) => addTo(all, t), salaryNotes ?? "") : salaryNotes;
}

/** The other notes with what a sorted call said of the notice period, and what went nowhere else. */
export function withOtherTalk(notes: string, byKey: Map<string, string>, other: string): string {
  const np = byKey.get(NP);
  return [np ? `NP: ${np}` : "", other].filter((t) => t.trim() !== "").reduce((all, t) => addTo(all, t), notes);
}

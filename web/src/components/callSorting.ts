// Where a candidate's spoken call goes once sorted, besides the call's own
// sections, on the screening call and the update call alike: everything about
// pay goes to Salary notes (1.212.2: CS takes their pay now, ES any other pay
// talk), never among the notes, and what was said of the notice period to the
// other notes as "NP: …". The salary's figures and the notice buttons are
// left for the recruiter to fill in.
import { addTo } from "./dictation/CallTranscript";
import type { Option } from "./useFieldSettings";

const CS = "current_salary";
const ES = "expected_salary";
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

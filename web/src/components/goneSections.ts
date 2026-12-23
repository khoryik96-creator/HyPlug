// Sections HyPlug once had on a call's form and no longer asks for: the
// candidate's update call had "Availability and notice" until the notice
// period came with its own buttons (1.257.0). A company that gave one another
// name keeps it (Settings › Dropdowns). Words typed in one before the update
// (a draft kept in the browser) go to Other notes under its name, and a note
// written with one opens with it for editing.
import type { CallAnswers, CallList } from "./CallItems";
import type { Option } from "./useFieldSettings";

export const GONE: Partial<Record<CallList, Option[]>> = {
  candidate_update_call: [{ key: "availability", label: "Availability and notice" }],
};

/** Those of the list not among the sections shown. */
const goneFrom = (list: CallList, items: readonly Option[]) => (GONE[list] ?? []).filter((g) => !items.some((i) => i.key === g.key));

/** The words typed in a section no longer shown, as a line for Other notes ("": none). */
export function goneWords(list: CallList, answers: CallAnswers, items: readonly Option[]): string {
  return goneFrom(list, items).flatMap((g) => { const t = answers[g.key]?.trim(); return t ? [`${g.label}: ${t}`] : []; }).join("\n");
}

/** The answers without those. */
export function withoutGone(list: CallList, answers: CallAnswers, items: readonly Option[]): CallAnswers {
  const gone = goneFrom(list, items).map((g) => g.key);
  return Object.fromEntries(Object.entries(answers).filter(([key]) => !gone.includes(key)));
}

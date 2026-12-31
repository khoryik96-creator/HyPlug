// What to ask on a call (Settings > Screening call, Reference check, or a contact's
// Business development call or Update call), a box
// per item, and the note they make: each label before its answer
// ("RFL: better prospects"), then any other notes.
import { CallBox } from "./CallBox";
import { Field } from "./Field";
import { type Option, useFieldSettings } from "./useFieldSettings";

export type CallList = "screening_call" | "reference_check" | "contact_bd_call" | "contact_update_call" | "candidate_update_call"
  | "candidate_internal_interview" | "contact_client_meeting";
export type CallAnswers = Record<string, string>;

/**
 * The call's note: "RFL: ..." for each item answered, in the list's order, then the other notes. A blank line ends the
 * answers, so one typed between the lines of an answer is left out: what stands below it stays under its label (1.307.1).
 */
export function callNote(items: { key: string; label: string }[], answers: CallAnswers, other: string): string {
  const lines = items.flatMap((i) => {
    const answer = (answers[i.key] ?? "").trim().replace(/\n\s*\n/g, "\n");
    return answer ? [`${i.label}: ${answer}`] : [];
  });
  return [lines.join("\n"), other.trim()].filter(Boolean).join("\n\n");
}

/** The items to ask, in order (hidden ones left out). */
export function useCallItems(list: CallList) {
  return useFieldSettings().options(list);
}

/**
 * `items`: the sections to show instead of the list's now (an edit keeps those it opened with).
 * `coming`: what the AI has written for each so far, while it sorts the call.
 */
export function CallItems({ list, items: kept, answers, onChange, coming }: {
  list: CallList; items?: Option[]; answers: CallAnswers; onChange: (a: CallAnswers) => void; coming?: Map<string, string>;
}) {
  const now = useCallItems(list);
  const items = kept ?? now;
  return (
    <div className="call-items full">
      {items.map((i) => (
        <Field key={i.key} label={i.label}>
          <CallBox rows={2} value={answers[i.key] ?? ""} coming={coming?.get(i.key)} onValue={(v) => { onChange({ ...answers, [i.key]: v }); }} />
        </Field>
      ))}
    </div>
  );
}

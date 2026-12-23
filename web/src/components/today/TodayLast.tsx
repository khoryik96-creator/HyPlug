// The line after pressing a row's button: what it did, in a few words, and
// Undo. For what is still to be done elsewhere it says so (the server's
// words: "Off your list. The offer to Dana Lim still waits for your
// approval."): Done takes a row off this person's list and does nothing else.
import { type Gone, leadsOwn, plainTitle } from "./todayModel";
import type { Choice } from "./useToday";

const GONE_WORDS: Record<Gone, string> = { done: "Done", later: "Put off", stop: "Stopped", not_a_fit: "Not a fit" };

/** A lead's own buttons and Not a fit changed a record: they are not undone from here. */
const undoable = ({ it, gone }: Choice) => gone !== "not_a_fit" && !leadsOwn(it);

export function TodayLast({ last, busy, className, onUndo }: { last: Choice; busy: boolean; className?: string; onUndo: () => void }) {
  return (
    <p className={className} role="status">
      {last.gone === "done" && last.it.doneSays ? last.it.doneSays : `${GONE_WORDS[last.gone]}: ${plainTitle(last.it)}.`}{" "}
      {undoable(last) && <button type="button" className="link" disabled={busy} onClick={onUndo}>Undo</button>}
    </p>
  );
}

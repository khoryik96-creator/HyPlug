// How a call ended (1.195.0): Interested, Not now, Not interested, Call back,
// No answer or Voicemail. From 1.200.2 the call forms no longer ask for it (the
// owner found the choices not helpful); a note saved with one before keeps it,
// shown as a small tag on the timeline, and editing that note leaves it as it is.
import { CALL_OUTCOME } from "../labels";
import type { Schemas } from "../api/client";
import "./call-outcome.css";

type Outcome = Schemas["CallOutcome"];
type Kind = Schemas["NoteKind"];

/**
 * A call's outcome on its form: only the one the note already had (a note
 * edited), never chosen there any more, nor brought back from a draft (1.204.1).
 */
export function useCallOutcome({ initial = null }: { kind: Kind; text: string; initial?: Outcome | null; initialDay?: string | null }) {
  return {
    outcome: initial,
    /** Call back's reminder days: none, as no outcome is chosen on the form. */
    reminders: [] as string[],
    remindOn: null,
    /** What the note says when nothing else was written: the outcome's name. */
    label: initial ? CALL_OUTCOME[initial] : "",
    reset: () => undefined,
  };
}

/** A call's outcome as a small tag (the timeline, the note read in full). */
export function OutcomeTag({ outcome }: { outcome?: Outcome | null }) {
  return outcome ? <span className={`outcome-tag o-${outcome}`}>{CALL_OUTCOME[outcome]}</span> : null;
}

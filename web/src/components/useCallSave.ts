// Saving a call (1.253.14), for every call form: the screening call, the calls
// written up in sections and a reference check from a file. One press saves
// once: from it until the page is left both Save buttons are off and say what
// goes on (the call ending, sorted, saved), so a second click or Enter does
// nothing; a save refused turns them on again, everything typed kept. Saved,
// the call's page is given up for good (never kept behind, brought back
// emptied) and the person lands on the main profile of its candidate or
// contact, unless they went to another page meanwhile: then they stay there.
import { useMutation } from "@tanstack/react-query";
import { type RefObject, useContext, useEffect, useRef, useState } from "react";

import { END_FIRST, END_SORT, ENDING, ENDING_SORT, SAVE_PRESSED, SORTING } from "./dictation/CallTranscript";
import { WORDS_READ, WORDS_SPOKEN } from "./dictation/useDictation";
import { giveUpPage, PageContext, useHoldPage, usePageHeldFor } from "./keptPages";
import { atCallForm, callFormSaved, newCallForm, sayCallSaved } from "./savedCalls";
import { TYPED_EVENT } from "./typedHold";

/** How far one press of Save has come: the call still to end (and be sorted), ended, on its way, saved. */
type Step = "ending" | "ended" | "saving" | "saved";

const WORDS = [WORDS_SPOKEN, WORDS_READ];
/** Why a call cannot be saved while the mic is on, or its words are read: they would be lost with the page. */
export const WORDS_FIRST = "Your words are still being written in: stop the mic, then save.";

/** What both Save buttons say while they are off for a while (null: their own name). */
export function saveDoing(step: Step | null, busy: string | null): string | null {
  if (step === "saved") return "Saved";
  if (step === "saving") return "Saving…";
  if (busy === SORTING) return "Sorting the call…";
  if (step === null) return null;
  return isRecorded(busy) ? "End the call first" : isEnding(busy) ? "Ending the call…" : "Saving…";
}

const isRecorded = (busy: string | null) => busy === END_FIRST || busy === END_SORT;
const isEnding = (busy: string | null) => busy === ENDING || busy === ENDING_SORT;
/** Whether the call is still recorded, or its last words read: Save then waits for its end. */
export const callGoesOn = (busy: string | null) => isRecorded(busy) || isEnding(busy);

export type SavedCall = {
  /** The page of the candidate or contact it was with ("#/candidates/cand_…"). */
  record: string;
  /** What that page says ("Update call saved."). */
  line: string;
  /** For the address only, when the page tells something of its own (?screeningSalary=kept). */
  query?: string;
};

export function useCallSave<Sent, Got>({ form, busy = null, draft, send, saved, wholePage = true }: {
  form: RefObject<HTMLFormElement | null>;
  /** Why there is nothing to save yet, as the call notes tell it (CallTranscript's onBusy). */
  busy?: string | null;
  /** What is saved, as the form stands (null: nothing to save). */
  draft: () => Sent | null;
  send: (d: Sent) => Promise<Got>;
  /** Saved: refreshes what it changed (not waited for) and says where it went. */
  saved: (got: Got, sent: Sent) => SavedCall;
  /** The page is this form's own: given up once saved. False: other work on it still keeps it (a reference
   *  check written up beside the file one). */
  wholePage?: boolean;
}) {
  const page = useContext(PageContext);
  const key = page?.key, hidden = page?.hidden ?? false;
  const [step, setStep] = useState<Step | null>(null);
  const now = useRef<Step | null>(null); // as it is at once: a second press comes before the page is redrawn
  const to = (s: Step | null) => { now.current = s; setStep(s); };
  const words = usePageHeldFor(WORDS);
  const letGo = useHoldPage(step === "saving" ? "The call is being saved" : null);
  const [id] = useState(newCallForm);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);
  // Its places in the browser's history: Back to one whose call is saved goes to the profile, never to an empty call.
  const opened = useRef(false);
  useEffect(() => {
    if (hidden) return;
    const was = atCallForm(id);
    if (was !== null && !opened.current) window.location.replace(was);
    opened.current = true;
  }, [id, hidden]);

  // Not saved: Save works again, and what was typed holds the page as before (typedHold.ts).
  const again = () => {
    to(null);
    form.current?.dispatchEvent(new Event(TYPED_EVENT, { bubbles: true }));
  };
  const save = useMutation({
    mutationFn: send,
    onSuccess: (got, sent) => {
      const { record, line, query = "" } = saved(got, sent);
      const onIt = key === undefined || window.location.hash === key; // else elsewhere by now: left there
      if (!gone.current) {
        to("saved");
        callFormSaved(id, record);
        if (wholePage && key !== undefined) giveUpPage(key); else letGo();
        // In the call's place in the history, so Back does not return to it.
        if (onIt) window.location.replace(record + query);
      }
      if (gone.current || !onIt || !query) sayCallSaved(record, line);
    },
    onError: again,
  });
  const start = () => {
    const d = draft();
    if (d === null) { to(null); return; }
    to("saving");
    save.mutate(d);
  };
  // Save pressed (either button, Enter, or a form submitted by code): once.
  const press = () => {
    if (now.current !== null || words) return;
    if (callGoesOn(busy)) to("ending"); // the call ends first, then it is saved by itself (1.126.0)
    else if (busy === null) start();
  };
  // The call ended (and sorted): saved as the form then stands, once it is drawn.
  useEffect(() => {
    if (now.current !== "ended" || words || busy === SORTING || callGoesOn(busy)) return;
    // Something else said by now: a call's words to sort after all (put back by hand).
    const next = busy === null ? start : again;
    queueMicrotask(() => { if (now.current === "ended") next(); });
  });

  return {
    error: save.error, press, step,
    /** Forgets a refused save's error (the form then starts from a newer version). */
    clearError: save.reset,
    /** Another call to save from this form (a file chosen), its page still open: none was pressed for it. */
    renew: () => { to(null); save.reset(); },
    /** Save is off: pressed already, or nothing can be saved yet. */
    off: step !== null || words || (busy !== null && !callGoesOn(busy)),
    doing: saveDoing(step, busy),
    /** Save was pressed while the call was recorded: it ends first (CallTranscript's endNow). */
    ending: step === "ending" || step === "ended",
    /** CallTranscript's onEndedNow: whether the call can be saved now. */
    ended: (ready: boolean) => { if (ready) to("ended"); else again(); },
    /** Beside Save, what it waits for (null: nothing). */
    waits: step !== null ? (step === "ending" ? SAVE_PRESSED[busy ?? ""] ?? null : null) : words ? WORDS_FIRST : callGoesOn(busy) ? null : busy,
  };
}

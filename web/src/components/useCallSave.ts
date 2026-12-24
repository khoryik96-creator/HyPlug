// Saving a call (1.253.18), for every call form: the screening call, the calls
// written up in sections and a reference check from a file. Pressed while the
// call is recorded, Save ends the recording and the call saves by itself
// (1.261.12); Enter in a box does nothing then. One press saves once: from it
// until the page is left both Save buttons are off and say what goes on (the
// call ending, sorted, saved), so a second click or Enter does nothing; a save
// refused turns them on again, everything typed kept. Every try at saving a
// call has the same name (saveKey.ts), so the server keeps it once even when
// its answer is lost or the page is reloaded meanwhile. Saved, the call's page
// is given up for good (never kept behind, brought back emptied), unless
// another form on it still holds work, and the person lands at the top of the
// main profile of its candidate or contact, or stays where they went
// meanwhile.
import { useMutation } from "@tanstack/react-query";
import { type KeyboardEvent, type RefObject, type SyntheticEvent, useContext, useEffect, useRef, useState } from "react";

import { partsLost } from "./dictation/callRecordingParts";
import { ENDING, ENDING_SORT, RECORDED, SAVE_PRESSED, SORTING } from "./dictation/CallTranscript";
import { WORDS_READ, WORDS_SPOKEN } from "./dictation/useDictation";
import { giveUpPage, PageContext, useHoldPage, usePageHeldFor } from "./keptPages";
import { atCallPage, callPageSaved, sayCallSaved } from "./savedCalls";
import { isUnclear, mayBeSaved, NoAnswer } from "./saveKey";
import { TYPED_EVENT } from "./typedHold";

/** How far one press of Save has come: the call still to end (and be sorted), ended, on its way, saved. */
type Step = "ending" | "ended" | "saving" | "saved";

const WORDS = [WORDS_SPOKEN, WORDS_READ];
/** Why a call cannot be saved while the mic is on, or its words are read: they would be lost with the page. */
export const WORDS_FIRST = "Your words are still being written in: stop the mic, then save.";

/** What both Save buttons do while a call is recorded: said beside them. */
export const ENDS_AND_SAVES = "Ends the recording and saves the call";

/** What both Save buttons say while they are off for a while (null: their own name). */
export function saveDoing(step: Step | null, busy: string | null): string | null {
  if (step === "saved") return "Saved";
  if (step === "saving") return "Saving…";
  if (busy === SORTING) return "Sorting the call…";
  if (step === null) return null;
  return callGoesOn(busy) ? "Ending the call…" : "Saving…";
}

/** Whether a call's last words are being read. */
const callIsRead = (busy: string | null) => busy === ENDING || busy === ENDING_SORT;
/** Whether the call is still recorded, or its last words read: Save then waits for its end. */
export const callGoesOn = (busy: string | null) => busy === RECORDED || callIsRead(busy);
/** Where Enter sends the form: browsers do that in every one-line box, on a tick and on a list to pick from. */
const sendsOnEnter = (at: EventTarget) => at instanceof HTMLInputElement || at instanceof HTMLSelectElement;

export type SavedCall = {
  /** The page of the candidate or contact it was with ("#/candidates/cand_…"). */
  record: string;
  /** What that page says ("Update call saved."). */
  line: string;
  /** For the address only, when the page tells something of its own (?screeningSalary=kept). */
  query?: string;
  /** How many parts of its recording could not be written down: said there too, as the page is left at once. */
  lost?: number | undefined;
};

/** Two forms on one page (a reference check written up, or from a file), one of them out of sight. */
export type Beside = {
  /** This form's call is saved and the page stays for the other's work: this one starts afresh. */
  startAfresh: () => void;
  /** How its save goes, to say so while it is out of sight. */
  onSaving: (how: "saving" | "refused" | null) => void;
};

/** The call forms open now: the page each is on, and whether it holds work not saved. */
const open = new Map<object, { page: string; holds: boolean }>();
const anotherHolds = (page: string, me: object) => [...open].some(([form, f]) => form !== me && f.page === page && f.holds);

export function useCallSave<Sent, Got>({ form, busy = null, draft, send, saved, refresh, holds, beside }: {
  form: RefObject<HTMLFormElement | null>;
  /** Why there is nothing to save yet, as the call notes tell it (CallTranscript's onBusy). */
  busy?: string | null;
  /** What is saved, as the form stands (null: nothing to save). */
  draft: () => Sent | null;
  send: (d: Sent) => Promise<Got>;
  /** Saved: lets go of what the form kept of it, and says where it went. */
  saved: (got: Got, sent: Sent) => SavedCall;
  /** Reads again what a call saved changes (not waited for): saved, or perhaps saved. */
  refresh: () => void;
  /** Whether the form holds work not saved: a call saved from another form on the page leaves it the page. */
  holds: boolean;
  beside?: Beside | undefined;
}) {
  const page = useContext(PageContext);
  const key = page?.key, hidden = page?.hidden ?? false;
  const [step, setStep] = useState<Step | null>(null);
  const now = useRef<Step | null>(null); // as it is at once: a second press comes before the page is redrawn
  const to = (s: Step | null) => { now.current = s; setStep(s); };
  const [heldUp, setHeldUp] = useState(false); // the call ended, and could not save by itself (the call notes say why)
  const words = usePageHeldFor(WORDS);
  const letGo = useHoldPage(step === "saving" ? "The call is being saved" : null);
  const [address] = useState(() => key ?? window.location.hash);
  const [me] = useState(() => ({}));
  useEffect(() => {
    open.set(me, { page: address, holds });
    return () => { open.delete(me); };
  }, [me, address, holds]);
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  // Its places in the browser's history: Back to one whose call is saved goes to the profile, never to an empty call.
  const place = useRef(0); // the latest one it was open at (0: none yet)
  useEffect(() => {
    if (hidden) return;
    const at = atCallPage(address);
    if (!at) return;
    if (at.saved !== null && place.current === 0 && !anotherHolds(address, me)) window.location.replace(at.saved);
    else place.current = Math.max(place.current, at.place);
  }, [address, hidden, me]);
  // Reloading or closing the browser tab asks while the save is on its way.
  useEffect(() => {
    if (step !== "saving") return undefined;
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", ask);
    return () => { window.removeEventListener("beforeunload", ask); };
  }, [step]);

  // Not saved: Save works again, and what was typed holds the page as before (typedHold.ts).
  const again = () => {
    to(null);
    form.current?.dispatchEvent(new Event(TYPED_EVENT, { bubbles: true }));
  };
  const save = useMutation({
    mutationFn: async (d: Sent) => {
      try { return await send(d); } catch (e) { throw isUnclear(e) ? new NoAnswer(e) : e; }
    },
    onSuccess: (got, sent) => {
      const { record, line, query = "", lost = 0 } = saved(got, sent);
      refresh();
      callPageSaved(address, place.current, record);
      const onIt = !gone.current && (key === undefined || window.location.hash === key); // else elsewhere by now: left there
      if (!gone.current) {
        to("saved");
        if (anotherHolds(address, me)) {
          letGo();
          beside?.startAfresh();
        } else if (key !== undefined) giveUpPage(key);
      }
      if (onIt) {
        window.location.replace(record + query); // in the call's place in the history, so Back does not return to it
        window.scrollTo({ top: 0 }); // the profile opens at its top, where it says the call is saved, not as far down as Save was
      }
      if (!onIt || !query) sayCallSaved(record, [line, partsLost(lost)].filter(Boolean).join(" "));
      else if (lost > 0) sayCallSaved(record, partsLost(lost));
    },
    onError: (e) => {
      if (mayBeSaved(e)) refresh();
      again();
    },
  });
  const how = step !== null && step !== "saved" ? "saving" : save.error || heldUp ? "refused" : null;
  useEffect(() => { beside?.onSaving(how); }, [how]); // eslint-disable-line react-hooks/exhaustive-deps -- told on change only
  const start = () => {
    const d = draft();
    if (d === null) { to(null); return; }
    to("saving");
    save.mutate(d);
  };
  // Save pressed (either button, Enter with no call recorded, or a form submitted by code): once.
  const press = () => {
    if (now.current !== null || words) return;
    setHeldUp(false);
    if (callGoesOn(busy)) to("ending"); // the call ends (CallTranscript's endNow), then it is saved by itself
    else if (busy === null) start();
  };
  // The call ended (and sorted): saved as the form then stands, once it is drawn.
  useEffect(() => {
    if (now.current !== "ended" || words || busy === SORTING || callGoesOn(busy)) return;
    // Something else said by now: a call's words to sort after all (put back by hand).
    const next = busy === null ? start : again;
    queueMicrotask(() => { if (now.current === "ended") next(); });
  });
  // Pressed just as the call ended by itself, before this form was told: no one says it ended, so
  // nothing would come of the press. Save works again, for what there is now (its words to sort first).
  useEffect(() => {
    if (step !== "ending" || busy === SORTING || callGoesOn(busy)) return undefined;
    const t = setTimeout(() => { if (now.current === "ending") again(); }); // a call just sorted says so before this
    return () => { clearTimeout(t); };
  });

  const recorded = step === null && busy === RECORDED;
  return {
    error: save.error, step,
    /** For the form: Save pressed; and Enter in a one-line box does nothing while a call is recorded, or typing a
     *  figure would end it (a browser's submit does not say whether a button was pressed). */
    form: {
      onSubmit: (e: SyntheticEvent) => { e.preventDefault(); press(); },
      onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter" && busy === RECORDED && !e.defaultPrevented && sendsOnEnter(e.target)) e.preventDefault(); },
    },
    /** Forgets a refused save's error (the form then starts from a newer version). */
    clearError: save.reset,
    /** Save is off: pressed already, or nothing can be saved yet. */
    off: step !== null || words || (busy !== null && !callGoesOn(busy)),
    doing: saveDoing(step, busy),
    /** Save was pressed while the call was recorded: it ends first (CallTranscript's endNow). */
    ending: step === "ending" || step === "ended",
    /** Save was pressed, and the call's last words are being read. */
    reading: step === "ending" && callIsRead(busy),
    /** CallTranscript's onEndedNow: whether the call can be saved now. */
    ended: (ready: boolean) => { if (now.current !== "ending") return; if (ready) { to("ended"); return; } setHeldUp(true); again(); },
    /** Both buttons' tip while they do more than their name says (null: nothing more). */
    tip: recorded && !words ? ENDS_AND_SAVES : null,
    /** Beside Save, what it does while a call is recorded, or waits for (null: nothing). */
    waits: step !== null ? (step === "ending" ? SAVE_PRESSED[busy ?? ""] ?? null : null) : words ? WORDS_FIRST : recorded ? ENDS_AND_SAVES : callGoesOn(busy) ? null : busy,
  };
}

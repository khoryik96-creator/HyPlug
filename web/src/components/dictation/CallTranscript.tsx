// "Speak the call": one box for the whole call, in whatever order it went.
// On "Sort into the boxes" the company's AI moves every part to the call's
// section it answers (RFL, LF, current salary...), in the speaker's words;
// the numbers never reach the AI (the server hides them and puts them back).
// Sorted text is added to those boxes and leaves this one; what could not be
// sorted stays here and is saved with the notes.
//
// A call can be recorded too, both sides (onCall): its words come in a few
// seconds behind the call; on End the whole call is handed back to be kept as
// a sensitive note. Record call is offered again after End: another
// recording (more of the same call, or after it dropped) is added after the
// words already there, in the box and in the kept call, never over them.
//
// Written first, sorted when asked (1.105.0): words spoken (with the mic, or a
// recorded call's) go into this box only, so the other boxes are the
// person's to type in while it goes on: nothing is put into them, under the
// cursor, until they press Sort. A recorded call's words are sorted before
// the call is saved (or the box emptied): salary talk never stays among the
// notes.
//
// Save pressed while a call is recorded ends it (endNow, 1.261.12), then the
// call saves by itself: kept whole, unsorted, or sorted first for who does not
// keep it. What stops that is brought into view, wherever Save was pressed.
import { useEffect, useId, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { CheckIcon, SparkIcon } from "../ActionIcons";
import { bringIntoView } from "../CallSaveTop";
import { askUntil, START_MS, throughTrouble } from "./askAgain";
import { PART_LIMITS, partsOf } from "./callParts";
import { partsLost } from "./callRecordingParts";
import { addSpoken, keptAfter, LEFT_OUT, leavesOut, recordingsOf, waitsAfter, without } from "./callWords";
import { DictationTextarea } from "./Dictate";
import { type CallWaits, clock, type KeptCall, minutesOf, RecordCallButton, RecordingBar, useElapsed } from "./RecordCall";
import { canRecordCall, useCallRecording } from "./useCallRecording";
import { useHoldPage, usePageHidden } from "../keptPages";

/** A recorded call stops by itself this close to the 100,000 characters a whole call is kept in. */
export const CALL_TEXT_LIMIT = 95000;
/** Why there is nothing to save yet while a call is recorded: Save then ends it (endNow). */
export const RECORDED = "The call is being recorded.";
/** Record call was pressed, the browser still asking for the share or the microphone: a save now would lose the call. */
export const STARTING = "The recording is still starting: allow the microphone first, then save.";
/** Once it has ended, its last words still being read; and one sorted before it is saved: it is not kept whole. */
export const ENDING = "The call is ending: its last words are being read.";
export const ENDING_SORT = "The call is ending: its last words are being read, to sort.";
/** Why a form cannot save while its words are being sorted. */
export const SORTING = "Sorting… save when done.";

/** What a form says once Save was pressed, by why it waits. */
export const SAVE_PRESSED: Record<string, string> = {
  [RECORDED]: "The call is ending: it then saves by itself.",
  [ENDING]: "The call's last words are being read: it then saves by itself.",
  [ENDING_SORT]: "The call's last words are being read: it is then sorted into the boxes and saves by itself.",
  [SORTING]: "The call is being sorted into the boxes: it then saves by itself.",
};

/** A call recorded with no words heard. */
export const NOTHING_HEARD = "Nothing was heard on the call: check that its sound was shared, and the microphone.";
/** The same of a recording after another. */
export const NOTHING_MORE = "Nothing was heard in this recording: check that its sound was shared, and the microphone. What was recorded before it is still here.";

export type CallSection = Schemas["DictationSection"];
export type SortedCall = { sections: Schemas["DictationSortedText"][]; other: string; rough?: boolean };
/** Sorted without the AI (1.195.0): it is off, has used its limit or gave nothing to use. */
export const ROUGH = "Roughly sorted without the AI (it is off, has used its limit or gave no answer that could be used): each sentence, as said, is in the box nearest in meaning. Check each box.";
type Kind = Schemas["DictationNotesKind"];

const ASK_EVERY_MS = 1000;
const GIVE_UP_MS: Record<Kind, number> = { notes: 2 * 60 * 1000, call: 6 * 60 * 1000, note: 6 * 60 * 1000 }; // a long call takes the AI minutes

/**
 * Adds text to a box's text, on a new line when it has some. What was typed
 * is left exactly as it is (a space just typed is kept), so a person typing
 * in the box while a sort lands goes on where they were.
 */
export function addTo(current: string | undefined, text: string): string {
  const now = current ?? "";
  if (!now.trim()) return text;
  return now.endsWith("\n") ? now + text : `${now}\n${text}`;
}

async function sortedCall(text: string, sections: CallSection[], kind: Kind, gone: () => boolean): Promise<SortedCall | null> {
  const started = await throughTrouble(async () => unwrap(await api.POST("/v1/dictations/sorts", { body: { text, sections, kind } })), gone, START_MS);
  const ask = async () => unwrap(await api.GET("/v1/dictations/sorts/{sortId}", { params: { path: { sortId: started.id } } }));
  const sorted = await askUntil(ask, (s) => {
    if (s.status === "failed") throw new Error(s.error ?? "The notes could not be sorted: they stay as spoken.");
    return s.status === "done" ? { sections: s.sections, other: s.other ?? "", rough: s.rough === true } : undefined;
  }, { every: ASK_EVERY_MS, giveUpMs: GIVE_UP_MS[kind], gone });
  if (sorted === "gone") return null;
  if (sorted !== "late") return sorted.got;
  throw new Error(kind === "call"
    ? "The AI is not answering: the full call is below; sort it again, or fill the boxes from it."
    : "The AI is not answering: the notes stay here, and are saved with the other notes.");
}

export function CallTranscript({ value, onValue, sections, dictate, onSorted, call, onCall, canKeep = false, onBusy, endNow = false, onEndedNow, saving = false, waits = null, onWaits }: {
  value: string; onValue: (v: string) => void; sections: CallSection[]; dictate: boolean;
  onSorted: (s: SortedCall) => void;
  /** The recorded call, once ended (kept whole, beside the boxes); null before. */
  call?: KeptCall | null;
  /** Calls can be recorded here: the call, once ended. */
  onCall?: (c: KeptCall) => void;
  /** Whether the person may keep a whole call (a sensitive note). */
  canKeep?: boolean;
  /** Why there is nothing to save yet (a call being recorded, or the notes being sorted), or null. */
  onBusy?: (why: string | null) => void;
  /**
   * Save was pressed while the call is recorded: it ends at once, as with End
   * (1.261.12). Its words read, the whole call is kept (a sensitive note) and
   * they leave this box unsorted (salary talk never stays among the notes), so
   * the form can save at once. Not all of it kept whole, or its words changed
   * in the box meanwhile: sorted into the boxes first, by themselves
   * (1.253.18). onEndedNow says whether it can save (false: nothing was heard,
   * or the AI did not sort all of it: said here, in view, to check, then save).
   */
  endNow?: boolean;
  onEndedNow?: (ready: boolean) => void;
  /** Save was pressed and the page not left yet: no other recording starts here, to be lost with it. */
  saving?: boolean;
  /** A recorded call's words waiting in the box for Sort, as a draft kept through a reload had them (1.145.0). */
  waits?: CallWaits | null;
  /** Told of the call's words to sort before saving (or null), for that draft: they are never saved as plain notes. */
  onWaits?: (w: CallWaits | null) => void;
}) {
  const [sorting, setSorting] = useState(false);
  const [rough, setRough] = useState(false); // the last sort was rough, without the AI (1.195.0)
  const [part, setPart] = useState<string | null>(null); // a long text sorted in parts: which one ("part 2 of 3")
  const [problem, setProblem] = useState<string | null>(null);
  const [callSorted, setCallSorted] = useState<number | null>(null); // the sorted call's minutes, to say so
  const [callToSort, setCallToSort] = useState<number | null>(waits?.seconds ?? null); // a recorded call ended, its words in the box (its seconds)
  const [heldUp, setHeldUp] = useState(0); // how many times Save was pressed and the ended call could not save by itself
  const whyAt = useRef<HTMLParagraphElement>(null); // where why is said
  const gone = useRef(false);
  const sortingNow = useRef(false); // one sort at a time
  const sortGoing = useRef<Promise<unknown>>(Promise.resolve()); // the last one begun, to wait for
  const callWords = useRef(""); // the whole recorded call, as it comes in
  const callWaits = useRef<CallWaits | null>(waits); // recorded calls put in the box, not sorted yet
  const id = useId();
  const latest = useRef(value); // the box as it is now (more may be spoken while a sort runs)
  const endingNow = useRef(endNow);
  useEffect(() => { endingNow.current = endNow; }, [endNow]);
  const callNow = useRef(call ?? null); // the call kept so far: a recording after it is added to it
  useEffect(() => { callNow.current = call ?? null; }, [call]);
  useEffect(() => { latest.current = value; }, [value]);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);

  /**
   * Sorts text into the boxes, a part at a time when it is long (the server
   * sorts only so much at once); whether all of it was, and what was not.
   */
  const sort = (text: string, kind: Kind = "notes"): Promise<{ ok: boolean; left: string; rough?: boolean }> => {
    const all = text.trim();
    if (!all || sortingNow.current) return Promise.resolve({ ok: false, left: all });
    const going = sortAll(all, kind);
    sortGoing.current = going;
    return going;
  };
  const sortAll = async (all: string, kind: Kind): Promise<{ ok: boolean; left: string; rough?: boolean }> => {
    let roughly = false;
    sortingNow.current = true;
    setSorting(true);
    setProblem(null);
    setRough(false);
    const parts = partsOf(all, PART_LIMITS[kind]);
    let done = 0;
    try {
      for (const part of parts) {
        setPart(parts.length > 1 ? `part ${String(done + 1)} of ${String(parts.length)}` : null);
        const got = await sortedCall(part, sections, kind, () => gone.current);
        if (!got || gone.current) break;
        onSorted(got);
        if (got.rough) { roughly = true; setRough(true); }
        // Sorted: it now reads in its sections. Only what was sent leaves the
        // box: words spoken or typed meanwhile stay, to sort next.
        const now = latest.current;
        const at = now.indexOf(part);
        const left = at < 0 ? now : (now.slice(0, at) + now.slice(at + part.length)).trim();
        latest.current = left;
        onValue(left);
        done += 1;
      }
    } catch (e) {
      if (!gone.current) {
        const why = e instanceof Error ? e.message : "The notes could not be sorted.";
        setProblem(done > 0 ? `${why} (${String(done)} of ${String(parts.length)} parts were sorted; Sort again does the rest.)` : why);
      }
    } finally {
      sortingNow.current = false;
      if (!gone.current) { setSorting(false); setPart(null); }
    }
    return { ok: done === parts.length, left: parts.slice(done).join("\n"), rough: roughly };
  };

  /** The kept call, as it is from now on. */
  const keepCall = (c: KeptCall) => { callNow.current = c; onCall?.(c); };

  /**
   * A recorded call, sorted when asked: its words leave the box (the whole
   * call is kept in its own place, as a sensitive note: salary talk never
   * stays among the notes) and go to the boxes; those that could not be
   * are sorted again with the next, or by themselves (again). True: all sorted by the AI, ready to save.
   */
  const sortCall = async (seconds: number, again = false): Promise<boolean> => {
    const left = [callNow.current?.unsorted, again ? "" : latest.current.trim()].filter(Boolean).join("\n");
    if (!again) {
      latest.current = "";
      onValue("");
      callWaits.current = null;
    }
    setCallToSort(null);
    const sorted = left ? await sort(left, "call") : { ok: true, left: "" };
    if (gone.current) return false;
    // The parts not sorted are kept with the call (none yet: words from before a reload): Sort the call again does only those.
    if (callNow.current || sorted.left) keepCall({ ...callNow.current ?? { text: left, seconds, keep: canKeep }, unsorted: sorted.left });
    if (sorted.ok) setCallSorted(minutesOf(seconds));
    return sorted.ok && !sorted.rough;
  };

  /** Save was pressed while the call was recorded: it saves now, or what stops it is said, in view. */
  const saveOrSay = (ready: boolean) => {
    if (gone.current) return;
    if (!ready) setHeldUp((n) => n + 1);
    onEndedNow?.(ready);
  };
  const pageHidden = usePageHidden();
  const seen = useRef(0);
  useEffect(() => { // on another page meanwhile: once back
    if (pageHidden || heldUp === seen.current) return;
    seen.current = heldUp;
    bringIntoView(whyAt.current);
  }, [heldUp, pageHidden]);

  const room = !call || call.text.length < CALL_TEXT_LIMIT; // room left in the kept call for another recording
  const rec = useCallRecording((text) => {
    const box = addSpoken(latest.current, text); // two pieces may come in at once
    callWords.current = addSpoken(callWords.current, text);
    latest.current = box;
    onValue(box); // into this box only: the others stay as the person has them
    const before = callNow.current ? callNow.current.text.length + 2 : 0; // a recording after another: kept with it
    return before + callWords.current.length >= CALL_TEXT_LIMIT; // as long as a whole call may be: ended here
  }, (seconds, lost) => {
    // The whole call is kept in its own place (after the recordings before it); its words wait in the box for Sort.
    const whole = callWords.current.trim();
    callWords.current = "";
    const saveAsked = endingNow.current;
    const before = callNow.current;
    // The recordings before it still waiting as they came, all in the kept call: they leave the box with this one.
    const waited = callToSort === null ? null : callWaits.current;
    const recordings = recordingsOf(waited);
    const allIn = (text: string) => recordings.length > 0 && recordings.every((r) => text.includes(r));
    const heard = latest.current.includes(whole);
    let left = heard ? without(latest.current, whole) : "";
    const keptWaiting = allIn(before?.text ?? "") && allIn(left);
    if (keptWaiting) left = recordings.reduce(without, left);
    // Typed notes may still be sorted (Sort pressed before this recording): the call's words after them.
    const sortNext = (seconds: number) => (sortingNow.current ? sortGoing.current.then(() => (gone.current ? false : sortCall(seconds))) : sortCall(seconds));
    if (!whole) {
      const why = lost > 0 ? `Nothing of ${before ? "this recording" : "the call"} was written in. ${partsLost(lost)}` : before ? NOTHING_MORE : NOTHING_HEARD;
      if (before && lost > 0) keepCall(keptAfter(before, "", 0, canKeep, lost));
      // The recordings before it wait for Sort: Save works again, so they are kept whole (sorted again if asked), or sorted.
      if (saveAsked && callToSort !== null && !(keptWaiting && canKeep && before?.keep)) { void sortNext(callToSort).then(() => { setProblem((p) => p ?? why); saveOrSay(false); }); return; }
      if (saveAsked && callToSort !== null) {
        latest.current = left;
        onValue(left);
        callWaits.current = null;
        setCallToSort(null);
        if (callNow.current) keepCall({ ...callNow.current, unsorted: [before?.unsorted, ...recordings].filter(Boolean).join("\n") });
      }
      setProblem(why);
      if (saveAsked) saveOrSay(false);
      return;
    }
    const kept = keptAfter(before, whole, seconds, canKeep, lost);
    keepCall(kept);
    // Whether every word recorded is in the kept call (not one's from before a reload that was still recorded then).
    const allKept = callToSort === null || allIn(before?.text ?? "");
    const savesItself = saveAsked && canKeep && kept.keep && allKept;
    // A call's words from before a reload still in the box (the call recorded on after it) are sorted first, never
    // saved as notes: anything else left in the box then, even words of it edited since (1.146.1).
    const earlier = callToSort !== null && !keptWaiting && left !== "";
    if (savesItself && heard && !earlier) {
      // Saved as it is: the whole call is kept; its words leave the box unsorted.
      latest.current = left;
      onValue(left);
      callWaits.current = null;
      setCallToSort(null);
      saveOrSay(true);
      return;
    }
    setCallSorted(null);
    const total = (callToSort ?? 0) + seconds; // a recording before it still waiting: both are sorted together
    if (saveAsked && !sortingNow.current) { void sortCall(total).then(saveOrSay); return; }
    if (saveAsked) void sortNext(total).then(saveOrSay);
    callWaits.current = waitsAfter(waited, seconds, whole);
    setCallToSort(latest.current.trim() ? total : null); // the box emptied meanwhile: nothing waits (until its words come back)
  }, { offered: Boolean(onCall) && room && !saving && canRecordCall() }); // the companion's shortcut records here too, again after End
  // Save pressed: the call ends as with End (once: a recording ended already is left as it is).
  useEffect(() => {
    if (endNow && rec.state === "recording") rec.end();
  }, [endNow, rec.state]); // eslint-disable-line react-hooks/exhaustive-deps -- told by the press only
  const recording = rec.state === "recording" || rec.state === "finishing";
  const sortingFor = useElapsed(sorting);
  const offerRecording = onCall && room && !recording && !saving && canRecordCall();
  const callWaiting = callToSort !== null && value.trim() !== ""; // a recorded call in the box, not sorted yet
  const notSaved = heldUp > 0 && !saving ? "Not saved yet. " : ""; // Save was pressed, and the call could not save by itself
  const alone = canKeep && (call?.keep ?? callToSort === null); // Save pressed now saves it by itself once ended: all of it kept
  const busy = rec.state === "finishing" ? (alone ? ENDING : ENDING_SORT) : recording ? RECORDED : sorting ? SORTING : rec.state === "starting" ? STARTING
    : callWaiting ? (call?.keep ? "Sort the call into the boxes first (or empty the call notes: the full call is kept)."
      : "Sort the call into the boxes first (emptying the call notes leaves the call out: it is not kept).") : null;
  useHoldPage(sorting ? "The call is being sorted" : null); // going elsewhere keeps the page, the sort going on
  useEffect(() => { onBusy?.(busy); }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps -- told on change only
  const told = useRef<CallWaits | null>(waits);
  useEffect(() => { // before the form's own effect keeps its draft (a child's effects run first)
    const words = recording ? callWords.current.trim() : "";
    const now = words ? { seconds: rec.seconds + (callWaiting ? callToSort : 0), words } : callWaiting ? callWaits.current : null;
    if (now?.words !== told.current?.words || now?.seconds !== told.current?.seconds) { told.current = now; onWaits?.(now); }
  });

  return (
    <div className="call-transcript full">
      {recording && <RecordingBar state={rec.state} seconds={rec.seconds} left={rec.left} lost={rec.lost} onEnd={rec.end}
        savePressed={endNow ? (alone ? "save" : "sort") : null} saveWaits={alone} onStopWaiting={rec.stopWaiting} />}
      {call && callSorted !== null && !recording && ( // said until the call is saved
        <p className="call-sorted" role="status">
          <CheckIcon /> {callSorted}-min call sorted into the boxes.{saving ? "" : " Check, then save."}
        </p>
      )}
      {rough && !sorting && <p ref={problem ? undefined : whyAt} className="call-waiting" role="status">{!problem && notSaved}{ROUGH}</p>}
      {callWaiting && !sorting && (
        <p className="call-waiting" role="status">
          {minutesOf(callToSort)}-min call is in the call notes. Type in the boxes below as you like, then sort it into them.
        </p>
      )}
      <div className="field">
        <label htmlFor={id}>Call notes</label>
        <DictationTextarea id={id} rows={recording ? 8 : 3} value={value}
          onValue={(v) => { // a piece coming in next adds to this
            latest.current = v;
            setProblem(null);
            const waits = callWaits.current;
            const back = recordingsOf(waits).some((r) => v.includes(r)); // its words back (undone, pasted): sorted first again
            if (!v.trim()) setCallToSort(null); // emptied: the call is not waiting
            else if (waits && callToSort === null && back) setCallToSort(waits.seconds);
            onValue(v);
          }}
          dictate={dictate && !recording} what="the call notes" />
        {offerRecording && dictate && ( // the mic never records the call with a Call sound device unasked (it once recorded only you)
          <p className="muted small call-mic-hint">The mic writes down only you. To record you and the other person, use <b>Record call</b>.</p>
        )}
        {onCall && call && !room && !recording && <p className="muted small">The full call is as long as one call may keep: save it, then record more in a new call.</p>}
      </div>
      {(sorting || !recording) && ( // while recording, the red bar says how it goes
        <div className="row call-transcript-bar">
          {offerRecording && <RecordCallButton starting={rec.state === "starting"} onStart={(withCallSound) => { void rec.start(withCallSound); }} />}
          {sorting
            ? <span className="muted small" role="status"><span className="spinner" aria-hidden="true" /> Sorting into the boxes…{part ? ` ${part}` : ""} {clock(sortingFor)}</span>
            : (
              <>
                {call?.unsorted && !callWaiting && ( // its words, not sorted (kept out of the box)
                  <button type="button" className="doc-btn" onClick={() => { void sortCall(call.seconds, true); }}>
                    <SparkIcon /> Sort the call again
                  </button>
                )}
                {value.trim() && !callWaiting && ( // said with the mic or typed: not held back, but said plainly
                  <span className="muted small call-unsorted">Not sorted yet: Save keeps it as it is, with the other notes.</span>
                )}
                <button type="button" className={value.trim() ? "primary btn-icon" : "doc-btn"} disabled={!value.trim()} onClick={() => {
                  latest.current = value;
                  if (callToSort !== null) void sortCall(callToSort);
                  else void sort(value, "notes");
                }}>
                  <SparkIcon /> Sort into the boxes
                </button>
              </>
            )}
        </div>
      )}
      {problem && <p ref={whyAt} className="warning small" role="alert">{notSaved}{problem}{leavesOut(call) && ` ${LEFT_OUT}`}</p>}
      {rec.error && (
        <p className="warning small" role="alert">{rec.error} <button type="button" className="link" onClick={rec.clearError}>OK</button></p>
      )}
    </div>
  );
}

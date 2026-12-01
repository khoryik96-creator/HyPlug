// "Speak the call": one box for the whole call, in whatever order it went.
// Each time a recording is written in (or on Sort), the company's AI moves
// every part to the call's section it answers (RFL, LF, current salary...),
// in the speaker's words; the numbers never reach the AI (the server hides
// them and puts them back). Sorted text is added to those boxes and leaves
// this one; what could not be sorted stays here and is saved with the notes.
//
// A call can be recorded too, both sides (onCall): its words come in a few
// seconds behind the call; on End the whole call is handed back to be kept as
// a sensitive note.
//
// Sorted as you go: words spoken (said with the mic, or a recorded call's)
// show first, as they are read, and every few seconds those not sorted yet go
// to the boxes, while the person still talks; at the end only the last words
// are left to sort. A question the words end on waits for its answer (a
// piece often ends where the other person starts to answer), and after the
// AI fails it is left alone for a minute (the end sorts it all again).
import { useEffect, useId, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { CheckIcon, SparkIcon } from "../ActionIcons";
import { DictationTextarea } from "./Dictate";
import { clock, type KeptCall, minutesOf, RecordCallButton, RecordingBar, useElapsed } from "./RecordCall";
import { canRecordCall, useCallRecording } from "./useCallRecording";
import { useHoldPage } from "../keptPages";

/** A recorded call stops by itself this close to the 100,000 characters a whole call is kept in. */
export const CALL_TEXT_LIMIT = 95000;
/** A call recorded with no words heard. */
export const NOTHING_HEARD = "Nothing was heard on the call: check that its sound was shared, and the microphone.";

export type CallSection = Schemas["DictationSection"];
export type SortedCall = { sections: Schemas["DictationSortedText"][]; other: string };
type Kind = Schemas["DictationNotesKind"];

const ASK_EVERY_MS = 1000;
/** Words spoken go to the boxes once this many are waiting (the rest at the end). */
const AS_YOU_GO_WORDS = 12;
/** After the AI could not sort as the call goes on, it is asked again this much later (or at the end). */
export const AS_YOU_GO_PAUSE_MS = 60 * 1000;
/** Whether sorting as it goes is still paused (until a moment, 0: not paused). */
const pausedNow = (until: number) => Date.now() < until;
/** Until when sorting as it goes pauses after the AI failed. */
const pauseFromNow = () => Date.now() + AS_YOU_GO_PAUSE_MS;
const HAN = /[\u3400-\u9fff\uf900-\ufaff]/g;
/** About how many words: Chinese is written without spaces, about two characters a word. */
export function wordsIn(text: string): number {
  const han = text.match(HAN)?.length ?? 0;
  return text.replace(HAN, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length + Math.ceil(han / 2);
}

/** What can be sorted while the person still talks: all but the questions it ends on, sorted with their answer later. */
export function readyToSort(text: string): string {
  const t = text.trim();
  if (!/[?？]["')\]]*$/.test(t)) return t;
  let end = 0;
  for (const m of t.matchAll(/[.!]["')\]]*(?=\s|$)|[。！]/g)) end = m.index + m[0].length;
  return t.slice(0, end).trim();
}
const GIVE_UP_MS: Record<Kind, number> = { notes: 2 * 60 * 1000, call: 6 * 60 * 1000, note: 6 * 60 * 1000 }; // a long call takes the AI minutes
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Adds text to a box's text, on a new line when it has some. */
export function addTo(current: string | undefined, text: string): string {
  const now = (current ?? "").trim();
  return now ? `${now}\n${text}` : text;
}

/** A call's next minute, after the words before it. */
const addSpoken = (current: string, text: string) => (current.trim() ? `${current.trim()} ${text}` : text);

async function sortedCall(text: string, sections: CallSection[], kind: Kind, gone: () => boolean): Promise<SortedCall | null> {
  const started = unwrap(await api.POST("/v1/dictations/sorts", { body: { text, sections, kind } }));
  const until = Date.now() + GIVE_UP_MS[kind];
  while (Date.now() < until) {
    await wait(ASK_EVERY_MS);
    if (gone()) return null;
    const s = unwrap(await api.GET("/v1/dictations/sorts/{sortId}", { params: { path: { sortId: started.id } } }));
    if (s.status === "done") return { sections: s.sections, other: s.other ?? "" };
    if (s.status === "failed") throw new Error(s.error ?? "The notes could not be sorted: they stay as spoken.");
  }
  throw new Error(kind === "call"
    ? "The AI is not answering: the full call is below; sort it again, or fill the boxes from it."
    : "The AI is not answering: the notes stay here, and are saved with the other notes.");
}

export function CallTranscript({ value, onValue, sections, dictate, onSorted, call, onCall, canKeep = false, onBusy }: {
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
}) {
  const [sorting, setSorting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [callSorted, setCallSorted] = useState<number | null>(null); // the sorted call's minutes, to say so
  const [callFailed, setCallFailed] = useState(false); // the recorded call could not be sorted: offer again
  const gone = useRef(false);
  const sortingNow = useRef(false); // one sort at a time
  const next = useRef<{ kind: Kind; all: boolean; endCall: boolean } | null>(null); // words came in during a sort: sorted after it
  const callWords = useRef(""); // the whole recorded call (the box loses what is sorted as it goes)
  const callEnded = useRef<number | null>(null); // the call ended (its seconds), its last words not sorted yet
  const callLeft = useRef(""); // a call's last words that could not be sorted (never left in the box: salary talk)
  const pausedUntil = useRef(0); // the AI failed as the call went on: not asked again before this (the end still is)
  const id = useId();
  const latest = useRef(value); // the box as it is now (more may be spoken while a sort runs)
  useEffect(() => { latest.current = value; }, [value]);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);

  /** Sorts text into the boxes; whether it was. */
  const sort = async (text: string, kind: Kind = "notes"): Promise<boolean> => {
    if (!text.trim() || sortingNow.current) return false;
    sortingNow.current = true;
    setSorting(true);
    setProblem(null);
    try {
      const got = await sortedCall(text.trim(), sections, kind, () => gone.current);
      if (!got || gone.current) return false;
      onSorted(got);
      // Sorted: it now reads in its sections. Only what was sent leaves the
      // box: words spoken or typed meanwhile stay, to sort next.
      const now = latest.current;
      const at = now.indexOf(text.trim());
      const left = at < 0 ? now : (now.slice(0, at) + now.slice(at + text.trim().length)).trim();
      latest.current = left;
      onValue(left);
      return true;
    } catch (e) {
      if (!gone.current) setProblem(e instanceof Error ? e.message : "The notes could not be sorted.");
      return false;
    } finally {
      sortingNow.current = false;
      if (!gone.current) setSorting(false);
    }
  };

  /**
   * The words in the box not sorted yet go to the boxes: as the person talks
   * (all false: once there are a few), or at the end (all). endCall: the
   * call ended, its last words go (finishCall). During a sort, all this
   * happens right after it.
   */
  const sortWhenFree = (kind: Kind, all: boolean, endCall = false) => {
    if (gone.current) return;
    if (sortingNow.current) {
      const was = next.current;
      next.current = { kind, all: all || (was?.all ?? false), endCall: endCall || (was?.endCall ?? false) };
      return;
    }
    if (endCall) { void finishCall(); return; }
    const text = all ? latest.current.trim() : readyToSort(latest.current);
    if (!text || (!all && (wordsIn(text) < AS_YOU_GO_WORDS || pausedNow(pausedUntil.current)))) return;
    void sort(text, kind).then((ok) => {
      if (gone.current) return;
      pausedUntil.current = ok || all ? 0 : pauseFromNow();
      const then = next.current;
      next.current = null;
      if (then) sortWhenFree(then.kind, then.all, then.endCall); // typed meanwhile: left for the next Sort
    });
  };

  /**
   * A recorded call's end: its last words leave the box (the whole call is
   * kept in its own place, as a sensitive note: salary talk never stays among
   * the notes) and are sorted; again (retry) sorts those that could not be.
   */
  const finishCall = async (again = false) => {
    const seconds = callEnded.current;
    if (seconds === null) return;
    const left = again ? callLeft.current : latest.current.trim();
    if (!again) {
      latest.current = "";
      onValue("");
    }
    callLeft.current = left;
    const ok = !left || await sort(left, "call");
    if (gone.current) return;
    callEnded.current = null;
    setCallFailed(!ok);
    if (ok) {
      callLeft.current = "";
      setCallSorted(minutesOf(seconds));
    }
    const then = next.current;
    next.current = null;
    if (then) sortWhenFree(then.kind, then.all, then.endCall);
  };

  const rec = useCallRecording((text) => {
    const box = addSpoken(latest.current, text); // two pieces may come in at once
    callWords.current = addSpoken(callWords.current, text);
    latest.current = box;
    onValue(box);
    sortWhenFree("call", false); // to the boxes as the call goes on
    return callWords.current.length >= CALL_TEXT_LIMIT; // as long as a whole call may be: ended here
  }, (seconds) => {
    // The whole call is kept in its own place; what is left in the box is sorted.
    const whole = callWords.current.trim();
    callWords.current = "";
    if (!whole) { setProblem(NOTHING_HEARD); return; }
    onCall?.({ text: whole, seconds, keep: canKeep });
    setCallSorted(null);
    setCallFailed(false);
    callEnded.current = seconds;
    sortWhenFree("call", true, true);
  }, { offered: Boolean(onCall) && !call && canRecordCall() }); // the companion's shortcut records here too
  const recording = rec.state === "recording" || rec.state === "finishing";
  const sortingFor = useElapsed(sorting);
  const offerRecording = onCall && !call && !recording && canRecordCall();
  const busy = recording ? "End the call first." : sorting ? "Sorting… save when done." : null;
  useHoldPage(sorting ? "The call is being sorted" : null); // going elsewhere keeps the page, the sort going on
  useEffect(() => { onBusy?.(busy); }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps -- told on change only

  return (
    <div className="call-transcript full">
      {recording && <RecordingBar state={rec.state} seconds={rec.seconds} waiting={rec.waiting} lost={rec.lost} onEnd={rec.end}
        onStopWaiting={rec.stopWaiting} />}
      {call && callSorted !== null && !recording && ( // said until the call is saved
        <p className="call-sorted" role="status">
          <CheckIcon /> {callSorted}-min call sorted into the boxes. Check, then save.
        </p>
      )}
      <div className="field">
        <label htmlFor={id}>Call notes</label>
        <DictationTextarea id={id} rows={recording ? 8 : 3} value={value}
          onValue={(v) => { latest.current = v; setProblem(null); onValue(v); }} // a piece coming in next adds to this
          dictate={dictate && !recording} what="the call notes"
          onSpoken={(v) => { latest.current = v; sortWhenFree("notes", false); }} // sorted as you speak
          onDictated={(v) => { latest.current = v; sortWhenFree("notes", true); }} />
      </div>
      {(sorting || !recording) && ( // while recording, the red bar says how it goes
        <div className="row call-transcript-bar">
          {offerRecording && <RecordCallButton starting={rec.state === "starting"} onStart={() => { void rec.start(); }} />}
          {sorting
            ? <span className="muted small" role="status"><span className="spinner" aria-hidden="true" /> Sorting into the boxes… {clock(sortingFor)}</span>
            : (
              <>
                {call && callFailed && ( // its last words, not sorted
                  <button type="button" className="link" onClick={() => { setCallFailed(false); callEnded.current = call.seconds; void finishCall(true); }}>
                    <SparkIcon /> Sort the call again
                  </button>
                )}
                <button type="button" className="link" title="Sort into the boxes below" disabled={!value.trim()} onClick={() => { latest.current = value; sortWhenFree("notes", true); }}>
                  <SparkIcon /> Sort
                </button>
              </>
            )}
        </div>
      )}
      {problem && <p className="warning small" role="alert">{problem}</p>}
      {rec.error && (
        <p className="warning small" role="alert">{rec.error} <button type="button" className="link" onClick={rec.clearError}>OK</button></p>
      )}
    </div>
  );
}

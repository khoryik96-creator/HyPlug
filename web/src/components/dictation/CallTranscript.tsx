// "Speak the call": one box for the whole call, in whatever order it went.
// Each time a recording is written in (or on Sort), the company's AI moves
// every part to the call's section it answers (RFL, LF, current salary...),
// in the speaker's words; the numbers never reach the AI (the server hides
// them and puts them back). Sorted text is added to those boxes and leaves
// this one; what could not be sorted stays here and is saved with the notes.
//
// A call can be recorded too, both sides (onCall): its words come in a
// minute at a time; on End the whole call leaves this box, is sorted into
// short notes per section, and is handed back to be kept as a sensitive note.
import { useEffect, useId, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { CheckIcon, SparkIcon } from "../ActionIcons";
import { DictationTextarea } from "./Dictate";
import { type KeptCall, minutesOf, RecordCallPanel, RecordingBar } from "./RecordCall";
import { canRecordCall, useCallRecording } from "./useCallRecording";

/** A recorded call stops by itself this close to the 100,000 characters a whole call is kept in. */
export const CALL_TEXT_LIMIT = 95000;

export type CallSection = Schemas["DictationSection"];
export type SortedCall = { sections: Schemas["DictationSortedText"][]; other: string };
type Kind = Schemas["DictationNotesKind"];

const ASK_EVERY_MS = 1000;
const GIVE_UP_MS: Record<Kind, number> = { notes: 2 * 60 * 1000, call: 6 * 60 * 1000 }; // a long call takes the AI minutes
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
  const id = useId();
  const latest = useRef(value); // the box as it is now (more may be spoken while a sort runs)
  useEffect(() => { latest.current = value; }, [value]);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);

  /** Sorts text into the boxes; whether it was. */
  const sort = async (text: string, kind: Kind = "notes"): Promise<boolean> => {
    if (!text.trim() || sorting) return false;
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
      onValue(at < 0 ? now : (now.slice(0, at) + now.slice(at + text.trim().length)).trim());
      return true;
    } catch (e) {
      if (!gone.current) setProblem(e instanceof Error ? e.message : "The notes could not be sorted.");
      return false;
    } finally {
      if (!gone.current) setSorting(false);
    }
  };
  const sortCall = async (text: string, seconds: number) => {
    setCallSorted(null);
    const ok = await sort(text, "call");
    if (gone.current) return;
    setCallFailed(!ok);
    if (ok) setCallSorted(minutesOf(seconds));
  };

  const rec = useCallRecording((text) => {
    const next = addSpoken(latest.current, text); // two minutes may come in at once
    latest.current = next;
    onValue(next);
    return next.length >= CALL_TEXT_LIMIT; // as long as a whole call may be: ended here
  }, (seconds) => {
    // The whole call leaves the box for its own place, and is sorted.
    const whole = latest.current.trim();
    if (!whole) { setProblem("Nothing was heard on the call: check that its sound was shared, and the microphone."); return; }
    latest.current = "";
    onValue("");
    onCall?.({ text: whole, seconds, keep: canKeep });
    void sortCall(whole, seconds);
  });
  const recording = rec.state === "recording" || rec.state === "finishing";
  const offerRecording = onCall && !call && !recording && canRecordCall();
  const busy = recording ? "End the call first: it is sorted into the boxes, then saved."
    : sorting ? "Sorting into the boxes: save when it is done." : null;
  useEffect(() => { onBusy?.(busy); }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps -- told on change only

  return (
    <div className="call-transcript full">
      {recording && <RecordingBar state={rec.state} seconds={rec.seconds} waiting={rec.waiting} lost={rec.lost} onEnd={rec.end}
        onStopWaiting={rec.stopWaiting} />}
      {call && callSorted !== null && !recording && ( // said until the call is saved
        <p className="call-sorted" role="status">
          <CheckIcon /> The {callSorted}-minute call is sorted into the boxes below. Check, then save.
        </p>
      )}
      <div className="field">
        <label htmlFor={id}>
          Call notes, in any order <span className="muted small">(sorted into the boxes below{recording ? " when you end" : ""})</span>
        </label>
        <DictationTextarea id={id} rows={recording ? 8 : 3} value={value}
          onValue={(v) => { latest.current = v; setProblem(null); onValue(v); }} // a minute coming in next adds to this
          dictate={dictate && !recording} what="the call notes" placeholder="Speak or type the call’s notes…"
          onDictated={(v) => { void sort(v); }} />
      </div>
      <div className="row call-transcript-bar">
        {sorting
          ? <span className="muted small" role="status"><span className="spinner" aria-hidden="true" /> Sorting into the boxes…</span>
          : recording
            ? rec.state === "recording" && rec.waiting > 0 && ( // when finishing, the red bar says so
              <span className="muted small"><span className="spinner" aria-hidden="true" /> Writing in the last minute…</span>
            )
            : (
              <>
                {call && callFailed && (
                  <button type="button" className="link" onClick={() => { void sortCall(call.text, call.seconds); }}><SparkIcon /> Sort the call again</button>
                )}
                <button type="button" className="link" disabled={!value.trim()} onClick={() => { void sort(value); }}>
                  <SparkIcon /> Sort into the boxes
                </button>
              </>
            )}
      </div>
      {problem && <p className="warning small" role="alert">{problem}</p>}
      {offerRecording && <RecordCallPanel starting={rec.state === "starting"} onStart={() => { void rec.start(); }} />}
      {rec.error && (
        <p className="warning small" role="alert">{rec.error} <button type="button" className="link" onClick={rec.clearError}>OK</button></p>
      )}
    </div>
  );
}

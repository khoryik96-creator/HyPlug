// A note said aloud (or a call recorded into it): the words go in where the
// cursor was, then the company's AI writes them as short notes, one point a
// line ("- "), and they take their place; "Undo (as spoken)" puts the words
// back as said. Every number, and an amount said in words, is kept from the
// AI and put back (the call notes' sort). Without the AI the words stay.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { api, ApiError, unwrap } from "../../api/client";
import { CheckIcon } from "../ActionIcons";
import { AI_WAIT_MS } from "../aiEmail/AiEmailHelp";
import { useHoldPage } from "../keptPages";
import { askUntil, START_MS, throughTrouble } from "./askAgain";

const ASK_EVERY_MS = 1000;
/** How long to wait for the notes: a long text (a recorded call) takes the AI minutes, as long as a call's notes. */
export function tidyWaitMs(words: string): number {
  return words.length > 20000 ? 6 * 60 * 1000 : AI_WAIT_MS;
}
let lastRun = 0;

type Step =
  | { kind: "tidying" }
  | { kind: "tidied"; spoken: string; tidied: string }
  | { kind: "kept"; why: string }
  | null;

/**
 * The note now with the words said (from..to in the note as it was) written
 * as notes, wherever the words still are: more said or typed before or after
 * them meanwhile stays. null when the words themselves changed.
 */
export function placeNotes(was: string, now: string, from: number, to: number, notes: string): string | null {
  const words = was.slice(from, to);
  if (now.startsWith(was.slice(0, to))) return putNotes(now, from, to, notes);
  const after = was.slice(from);
  if (now.endsWith(after)) {
    const at = now.length - after.length;
    return putNotes(now, at, at + words.length, notes);
  }
  return null;
}

/** Short notes where the words said were, on lines of their own. */
export function putNotes(value: string, from: number, to: number, notes: string): string {
  const before = value.slice(0, from).replace(/[ \t]+$/, "");
  const after = value.slice(to).replace(/^[ \t]+/, "");
  return `${before}${before && !before.endsWith("\n") ? "\n" : ""}${notes.trim()}${after && !after.startsWith("\n") ? "\n" : ""}${after}`;
}

export function useSpokenNote(value: string, onValue: (v: string) => void): {
  /** The words said (or a call recorded) went in: value is the note now, from..to the words. */
  tidy: (value: string, from: number, to: number) => void;
  /** The note was added: what was said about it goes (not a tidy under way). */
  reset: () => void;
  bar: ReactNode; tidying: boolean;
} {
  const [step, setStep] = useState<Step>(null);
  const latest = useRef(value);
  // Current as soon as the note is (before anything else runs): an answer landing
  // right after more words went in places its notes in the note with them.
  useLayoutEffect(() => { latest.current = value; });
  const run = useRef(0); // the tidy under way (0: none); a new one, or Keep as said, ends the one before
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);

  const tidy = (said: string, from: number, to: number) => {
    const words = said.slice(from, to).trim();
    if (!words || run.current) return; // one at a time: more words meanwhile stay as said
    const id = ++lastRun;
    run.current = id;
    setStep({ kind: "tidying" });
    const stopped = () => gone.current || run.current !== id; // left, or Keep as said
    void (async () => {
      let why: string | null = null;
      try {
        const started = await throughTrouble(async () => unwrap(await api.POST("/v1/dictations/sorts",
          { body: { text: words, sections: [], kind: "note" } })), stopped, START_MS);
        const ask = async () => unwrap(await api.GET("/v1/dictations/sorts/{sortId}", { params: { path: { sortId: started.id } } }));
        const written = await askUntil(ask, (s) => (s.status === "done" || s.status === "failed" ? s : undefined),
          { every: ASK_EVERY_MS, giveUpMs: tidyWaitMs(words), gone: stopped });
        if (written === "gone") return;
        if (written === "late") why = "The AI took too long: kept as you said it.";
        else if (written.got.status === "failed") why = `The AI could not tidy it (${written.got.error ?? "no reason given"}): kept as you said it.`;
        else {
          const notes = (written.got.other ?? "").trim();
          const now = latest.current;
          const tidied = notes ? placeNotes(said, now, from, to, notes) : null;
          if (tidied !== null) {
            run.current = 0;
            onValue(tidied);
            setStep({ kind: "tidied", spoken: now, tidied });
            return;
          }
          why = notes ? "The words said were changed meanwhile: kept as they are." : "The AI wrote nothing: kept as you said it.";
        }
      } catch (e) {
        // The AI off (or its limit used): the words stay as said, quietly.
        if (!(e instanceof ApiError && e.code === "DICTATION_SORT_AI_OFF")) {
          why = `The AI could not tidy it (${e instanceof Error ? e.message : "it failed"}): kept as you said it.`;
        }
      }
      if (stopped()) return;
      run.current = 0;
      setStep(why ? { kind: "kept", why } : null);
    })();
  };

  // The tidied note is kept once it is changed (Undo would lose the change).
  const shown = step?.kind === "tidied" && value !== step.tidied ? null : step;
  const bar = !shown ? null : shown.kind === "tidying" ? (
    <p className="spoken-bar" role="status">
      <span className="spinner" aria-hidden="true" /> Tidying what you said…
      <button type="button" className="link" onClick={() => { run.current = 0; setStep(null); }}>Keep as said</button>
    </p>
  ) : shown.kind === "tidied" ? (
    <p className="spoken-bar done" role="status">
      <CheckIcon /> Tidied by AI
      <button type="button" className="link" onClick={() => { onValue(shown.spoken); setStep(null); }}>Undo (as spoken)</button>
    </p>
  ) : (
    <p className="warning small" role="alert">{shown.why} <button type="button" className="link" onClick={() => { setStep(null); }}>OK</button></p>
  );
  const reset = () => { if (!run.current) setStep(null); };
  useHoldPage(step?.kind === "tidying" ? "The note is being written" : null); // going elsewhere keeps the page meanwhile
  return { tidy, reset, bar, tidying: step?.kind === "tidying" };
}

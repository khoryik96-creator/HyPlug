// A note said aloud (or a call recorded into it): the words go in where the
// cursor was, then the company's AI writes them as short notes, one point a
// line ("- "), and they take their place; "Undo (as spoken)" puts the words
// back as said. Every number, and an amount said in words, is kept from the
// AI and put back (the call notes' sort). Without the AI the words stay.
import { type ReactNode, useEffect, useRef, useState } from "react";

import { api, ApiError, unwrap } from "../../api/client";
import { CheckIcon } from "../ActionIcons";
import { AI_WAIT_MS } from "../aiEmail/AiEmailHelp";

const ASK_EVERY_MS = 1000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Step =
  | { kind: "tidying" }
  | { kind: "tidied"; spoken: string; tidied: string }
  | { kind: "kept"; why: string }
  | null;

/** Short notes where the words said were, on lines of their own. */
export function putNotes(value: string, from: number, to: number, notes: string): string {
  const before = value.slice(0, from).replace(/[ \t]+$/, "");
  const after = value.slice(to).replace(/^[ \t]+/, "");
  return `${before}${before && !before.endsWith("\n") ? "\n" : ""}${notes.trim()}${after && !after.startsWith("\n") ? "\n" : ""}${after}`;
}

export function useSpokenNote(value: string, onValue: (v: string) => void): {
  /** The words said (or a call recorded) went in: value is the note now, from..to the words. */
  tidy: (value: string, from: number, to: number) => void;
  bar: ReactNode; tidying: boolean;
} {
  const [step, setStep] = useState<Step>(null);
  const latest = useRef(value);
  useEffect(() => { latest.current = value; });
  const busy = useRef(false);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);

  const tidy = (said: string, from: number, to: number) => {
    const words = said.slice(from, to).trim();
    if (!words || busy.current) return; // one at a time: more words meanwhile stay as said
    busy.current = true;
    setStep({ kind: "tidying" });
    const stopped = () => gone.current || !busy.current; // left, or Keep as said
    void (async () => {
      let why: string | null = null;
      try {
        const started = unwrap(await api.POST("/v1/dictations/sorts", { body: { text: words, sections: [], kind: "note" } }));
        const until = Date.now() + AI_WAIT_MS;
        for (;;) {
          if (stopped()) return;
          if (Date.now() > until) { why = "The AI took too long: kept as you said it."; break; }
          await wait(ASK_EVERY_MS);
          if (stopped()) return;
          const s = unwrap(await api.GET("/v1/dictations/sorts/{sortId}", { params: { path: { sortId: started.id } } }));
          if (s.status === "failed") { why = `The AI could not tidy it (${s.error ?? "no reason given"}): kept as you said it.`; break; }
          if (s.status !== "done") continue;
          const notes = (s.other ?? "").trim();
          if (!notes) { why = "The AI wrote nothing: kept as you said it."; break; }
          if (latest.current !== said) { why = null; break; } // the note changed meanwhile: left as it is
          const tidied = putNotes(said, from, to, notes);
          busy.current = false;
          onValue(tidied);
          setStep({ kind: "tidied", spoken: said, tidied });
          return;
        }
      } catch (e) {
        // The AI off (or its limit used): the words stay as said, quietly.
        if (!(e instanceof ApiError && e.code === "DICTATION_SORT_AI_OFF")) {
          why = `The AI could not tidy it (${e instanceof Error ? e.message : "it failed"}): kept as you said it.`;
        }
      }
      busy.current = false;
      if (!gone.current) setStep(why ? { kind: "kept", why } : null);
    })();
  };

  // The tidied note is kept once it is changed (Undo would lose the change).
  const shown = step?.kind === "tidied" && value !== step.tidied ? null : step;
  const bar = !shown ? null : shown.kind === "tidying" ? (
    <p className="spoken-bar" role="status">
      <span className="spinner" aria-hidden="true" /> Tidying what you said…
      <button type="button" className="link" onClick={() => { busy.current = false; setStep(null); }}>Keep as said</button>
    </p>
  ) : shown.kind === "tidied" ? (
    <p className="spoken-bar done" role="status">
      <CheckIcon /> Tidied by AI
      <button type="button" className="link" onClick={() => { onValue(shown.spoken); setStep(null); }}>Undo (as spoken)</button>
    </p>
  ) : (
    <p className="warning small" role="alert">{shown.why} <button type="button" className="link" onClick={() => { setStep(null); }}>OK</button></p>
  );
  return { tidy, bar, tidying: step?.kind === "tidying" };
}

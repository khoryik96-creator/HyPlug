// The outcome a call's note points to (1.195.0): once the server has learned
// from enough calls saved with an outcome, the note's words, as typed so far,
// are read by the meaning model on the server and weighed by what was learned.
// Asked a moment after typing stops, and again only once the words grew or
// shrank by a few; an answer on its way still shows when a word or two was
// typed meanwhile (it is not asked again for those), but not once a newer
// one was asked, the form was emptied or the kind changed. Only a help, so
// an error shows nothing. Never chosen, nor saved, by itself.
import { useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";

type Outcome = Schemas["CallOutcome"];

/** How long after typing stops the note is read (ms). */
export const SUGGEST_AFTER_MS = 1500;
/** How often a reading is asked about, and how many times at most. */
const POLL_MS = 800;
const POLLS = 12;
/** The fewest words worth reading, and how many more (or fewer) before reading again. */
const MIN_WORDS = 3;
const AGAIN_AFTER_WORDS = 4;

const pause = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

export function useOutcomeSuggestion(kind: Schemas["NoteKind"] | null, text: string): Outcome | null {
  const [got, setGot] = useState<Outcome | null>(null);
  const asked = useRef<number | null>(null); // the words in the note when last read
  const round = useRef(0); // the latest reading asked: an answer to an older one is not shown
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const ask = kind !== null && words >= MIN_WORDS ? text.trim() : "";
  // Emptied (a call saved and the form cleared, or the words taken out): the
  // suggestion goes with them, and the next call is read afresh.
  const empty = words < MIN_WORDS;
  const [wasEmpty, setWasEmpty] = useState(empty);
  if (empty !== wasEmpty) {
    setWasEmpty(empty);
    if (empty) setGot(null);
  }
  // Another kind (an outcome tapped) or the form gone: an answer on its way is for no one.
  useEffect(() => () => { round.current += 1; }, [kind]);
  useEffect(() => {
    if (empty) { asked.current = null; round.current += 1; }
    if (!ask || kind === null) return;
    if (asked.current !== null && Math.abs(words - asked.current) < AGAIN_AFTER_WORDS) return;
    const timer = setTimeout(() => {
      asked.current = words;
      const mine = ++round.current;
      void (async () => {
        let s = unwrap(await api.POST("/v1/notes/outcome-suggestions", { body: { kind, text: ask } }));
        for (let i = 0; round.current === mine && s.status === "reading" && s.id && i < POLLS; i++) {
          await pause(POLL_MS);
          s = unwrap(await api.GET("/v1/notes/outcome-suggestions/{suggestionId}", { params: { path: { suggestionId: s.id } } }));
        }
        if (round.current === mine) setGot(s.status === "done" && s.outcome ? s.outcome : null);
      })().catch(() => { /* only a help: nothing shown */ });
    }, SUGGEST_AFTER_MS);
    // Typing on only waits longer to ask: what is being read now still answers.
    return () => { clearTimeout(timer); };
  }, [kind, ask, words, empty]);
  return kind !== null && !empty ? got : null;
}

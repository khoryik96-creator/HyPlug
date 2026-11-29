// "Speak the call": one box for the whole call, in whatever order it went.
// Each time a recording is written in (or on Sort), the company's AI moves
// every part to the call's section it answers (RFL, LF, current salary...),
// in the speaker's words; the numbers never reach the AI (the server hides
// them and puts them back). Sorted text is added to those boxes and leaves
// this one; what could not be sorted stays here and is saved with the notes.
import { useEffect, useId, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { SparkIcon } from "../ActionIcons";
import { DictationTextarea } from "./Dictate";

export type CallSection = Schemas["DictationSection"];
export type SortedCall = { sections: Schemas["DictationSortedText"][]; other: string };

const ASK_EVERY_MS = 1000;
const GIVE_UP_MS = 2 * 60 * 1000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Adds text to a box's text, on a new line when it has some. */
export function addTo(current: string | undefined, text: string): string {
  const now = (current ?? "").trim();
  return now ? `${now}\n${text}` : text;
}

async function sortedCall(text: string, sections: CallSection[], gone: () => boolean): Promise<SortedCall | null> {
  const started = unwrap(await api.POST("/v1/dictations/sorts", { body: { text, sections } }));
  const until = Date.now() + GIVE_UP_MS;
  while (Date.now() < until) {
    await wait(ASK_EVERY_MS);
    if (gone()) return null;
    const s = unwrap(await api.GET("/v1/dictations/sorts/{sortId}", { params: { path: { sortId: started.id } } }));
    if (s.status === "done") return { sections: s.sections, other: s.other ?? "" };
    if (s.status === "failed") throw new Error(s.error ?? "The notes could not be sorted: they stay as spoken.");
  }
  throw new Error("The AI is not answering: the notes stay here, and are saved with the other notes.");
}

export function CallTranscript({ value, onValue, sections, dictate, onSorted }: {
  value: string; onValue: (v: string) => void; sections: CallSection[]; dictate: boolean;
  onSorted: (s: SortedCall) => void;
}) {
  const [sorting, setSorting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const gone = useRef(false);
  const id = useId();
  const latest = useRef(value); // the box as it is now (more may be spoken while a sort runs)
  useEffect(() => { latest.current = value; }, [value]);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);

  const sort = async (text: string) => {
    if (!text.trim() || sorting) return;
    setSorting(true);
    setProblem(null);
    try {
      const got = await sortedCall(text.trim(), sections, () => gone.current);
      if (!got || gone.current) return;
      onSorted(got);
      // Sorted: it now reads in its sections. Only what was sent leaves the
      // box: words spoken or typed meanwhile stay, to sort next.
      const now = latest.current;
      const at = now.indexOf(text.trim());
      onValue(at < 0 ? now : (now.slice(0, at) + now.slice(at + text.trim().length)).trim());
    } catch (e) {
      if (!gone.current) setProblem(e instanceof Error ? e.message : "The notes could not be sorted.");
    } finally {
      if (!gone.current) setSorting(false);
    }
  };

  return (
    <div className="call-transcript full">
      <div className="field">
        <label htmlFor={id}>Call notes, in any order <span className="muted small">(sorted into the boxes below)</span></label>
        <DictationTextarea id={id} rows={3} value={value} onValue={(v) => { setProblem(null); onValue(v); }} dictate={dictate}
          what="the call notes" placeholder="Speak or type the call’s notes…" onDictated={(v) => { void sort(v); }} />
      </div>
      <div className="row call-transcript-bar">
        {sorting
          ? <span className="muted small" role="status"><span className="spinner" aria-hidden="true" /> Sorting into the boxes…</span>
          : <button type="button" className="link" disabled={!value.trim()} onClick={() => { void sort(value); }}>
            <SparkIcon /> Sort into the boxes
          </button>}
      </div>
      {problem && <p className="warning small" role="alert">{problem}</p>}
    </div>
  );
}

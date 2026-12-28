// The mic beside a text box: click to speak, click again to stop; the words
// appear where the cursor was, a few seconds behind the speaker as each
// piece is read (pieces.ts), to edit. The small EN / BM / 中 button says
// which language is spoken (English unless chosen; remembered here).
import { type TextareaHTMLAttributes, useEffect, useLayoutEffect, useRef } from "react";

import { MicIcon, StopIcon } from "../ActionIcons";
import type { AskNames } from "./callNames";
import { canRecord, LANGUAGES, useDictation } from "./useDictation";
import "./dictation.css";
import { TYPED_EVENT } from "../typedHold";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Text put in at a cursor (start..end of value), with a space where words would touch. */
export function insertAt(value: string, start: number, end: number, text: string): { value: string; caret: number } {
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const tail = after && !/^\s/.test(after) ? " " : "";
  const put = lead + text + tail;
  return { value: before + put + after, caret: before.length + lead.length + text.length };
}

/** onText: the whole of what was said, once read; onPiece (optional): the words as they are read, while speaking; names: those that may be said. */
export function DictateButton({ onText, onPiece, what, names }: {
  onText: (text: string) => void; onPiece?: (text: string) => void; what: string; names?: AskNames | undefined;
}) {
  const d = useDictation(onText, onPiece, names);
  if (!canRecord()) return null;
  const lang = LANGUAGES.find((l) => l.code === d.language) ?? LANGUAGES[0];
  const next = LANGUAGES[(LANGUAGES.findIndex((l) => l.code === d.language) + 1) % LANGUAGES.length];
  return (
    <span className="dictate">
      {d.state === "recording" ? (
        <button type="button" className="dictate-mic on" aria-label={`Stop and write it in ${what}`} data-tip="Stop: write it in"
          onClick={d.stop}>
          <StopIcon /> <span className="dictate-time">{clock(d.seconds)}</span>
        </button>
      ) : d.state === "reading" ? (
        <span className="dictate-reading" role="status"><span className="spinner" aria-hidden="true" /> Writing…</span>
      ) : (
        <button type="button" className="dictate-mic" aria-label={`Speak ${what}`} data-tip="Speak instead of typing"
          disabled={d.state === "starting"} onClick={() => { void d.start(); }}>
          <MicIcon />
        </button>
      )}
      {d.state !== "recording" && d.state !== "reading" && lang && next && (
        <button type="button" className="dictate-lang" aria-label={`${lang.short}, language spoken: ${lang.name} (change to ${next.name})`}
          data-tip={`Spoken in ${lang.name}`} onClick={() => { d.pickLanguage(next.code); }}>{lang.short}</button>
      )}
      {d.error && (
        <span className="dictate-error" role="alert">
          {d.error} <button type="button" className="link" onClick={d.clearError}>OK</button>
        </span>
      )}
    </span>
  );
}

/** A text box with the mic in its corner (when the person may dictate). */
export function DictationTextarea({ value, onValue, dictate, what, names, onDictated, onSpoken, mic, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string; onValue: (v: string) => void; dictate: boolean; what: string;
  /** The names that may be said (callNames.ts), to be written as they are spelt. */
  names?: AskNames | undefined;
  /** A mic of the box's own in the corner instead (a call box's: both sides of the call, 1.170.1). */
  mic?: React.ReactNode;
  /** Dictated words went in: the box's whole text now, and where the words said are in it. */
  onDictated?: (v: string, said: { from: number; to: number }) => void;
  /** Words read while still speaking went in (the box's text now); onDictated follows once all is read. */
  onSpoken?: (v: string) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(value); // the box as it is (words come in between renders)
  useEffect(() => { latest.current = value; }, [value]);
  const said = useRef<{ from: number; to: number; text: string } | null>(null); // this dictation's words, and where they are
  const keepCaret = useRef<{ from: number; to: number } | null>(null); // where the person's cursor goes once the words show
  const heard = useRef(false); // words came in: the page holds what was typed, as for typing (typedHold)
  useEffect(() => {
    if (heard.current) { heard.current = false; box.current?.dispatchEvent(new Event(TYPED_EVENT, { bubbles: true })); }
  }, [value]);
  useLayoutEffect(() => {
    const el = box.current, caret = keepCaret.current;
    keepCaret.current = null;
    if (el && caret && document.activeElement === el) el.setSelectionRange(caret.from, caret.to);
  }, [value]);
  // Where the words said so far are now (the box may have been changed around them); null when they were changed.
  const whereSaid = (now: string) => {
    const at = said.current;
    if (!at || now.slice(at.from, at.to) === at.text) return at;
    let best = -1; // where they are now, the nearest to where they were
    for (let i = now.indexOf(at.text); i >= 0; i = now.indexOf(at.text, i + 1)) {
      if (best < 0 || Math.abs(i - at.from) < Math.abs(best - at.from)) best = i;
    }
    return best < 0 ? null : { from: best, to: best + at.text.length, text: at.text };
  };
  // The next words read: where the cursor was for the first, then after the words before.
  const piece = (text: string) => {
    const el = box.current;
    const now = latest.current;
    const at = whereSaid(now);
    const typingHere = !!el && document.activeElement === el;
    const start = at ? at.to : typingHere ? el.selectionStart : now.length;
    const end = at ? at.to : typingHere ? el.selectionEnd : now.length;
    const next = insertAt(now, start, end, text);
    latest.current = next.value;
    const from = at ? at.from : next.caret - text.length;
    said.current = { from, to: next.caret, text: next.value.slice(from, next.caret) };
    // Where the person's cursor goes (1.122.0): never here from another box (words keep coming in while they
    // type elsewhere, e.g. during a recorded call); in this box, after the first words (put where it was), else
    // where it was in the text (moved on by the words when they went in before it).
    const caret = !typingHere ? null : !at ? { from: next.caret, to: next.caret } : (() => {
      const added = next.value.length - now.length;
      const keep = (i: number) => (i >= end ? i + added : i);
      return { from: keep(el.selectionStart), to: keep(el.selectionEnd) };
    })();
    onValue(next.value);
    onSpoken?.(next.value);
    keepCaret.current = caret; // put back once the box shows the words (setting its text moves the cursor to the end)
    heard.current = true;
  };
  // All of it read: what was said is tidied or sorted once, as a whole.
  const done = () => {
    if (!said.current) return;
    const now = latest.current;
    const at = whereSaid(now) ?? { from: now.length, to: now.length }; // changed since: nothing to tidy
    said.current = null;
    onDictated?.(now, { from: at.from, to: at.to });
  };
  return (
    <span className={dictate || mic ? "dictation-box" : undefined}>
      <textarea ref={box} value={value} onChange={(e) => { keepCaret.current = null; onValue(e.target.value); }} {...rest} />
      {mic ?? (dictate && <DictateButton onPiece={piece} onText={done} what={what} names={names} />)}
    </span>
  );
}

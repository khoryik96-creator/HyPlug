// The mic beside a text box: click to speak, click again to stop; the words
// appear where the cursor was, a few seconds behind the speaker as each
// piece is read (pieces.ts), to edit. The small EN / BM / 中 button says
// which language is spoken (English unless chosen; remembered here).
import { type TextareaHTMLAttributes, useEffect, useRef } from "react";

import { MicIcon, StopIcon } from "../ActionIcons";
import { canRecord, LANGUAGES, useDictation } from "./useDictation";
import "./dictation.css";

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

/** onText: the whole of what was said, once read; onPiece (optional): the words as they are read, while speaking. */
export function DictateButton({ onText, onPiece, what }: { onText: (text: string) => void; onPiece?: (text: string) => void; what: string }) {
  const d = useDictation(onText, onPiece);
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
        <button type="button" className="dictate-lang" aria-label={`Language spoken: ${lang.name} (change to ${next.name})`}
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
export function DictationTextarea({ value, onValue, dictate, what, onDictated, onSpoken, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string; onValue: (v: string) => void; dictate: boolean; what: string;
  /** Dictated words went in: the box's whole text now, and where the words said are in it. */
  onDictated?: (v: string, said: { from: number; to: number }) => void;
  /** Words read while still speaking went in (the box's text now); onDictated follows once all is read. */
  onSpoken?: (v: string) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(value); // the box as it is (words come in between renders)
  useEffect(() => { latest.current = value; }, [value]);
  const said = useRef<{ from: number; to: number } | null>(null); // where this dictation's words are going
  // The next words read: where the cursor was for the first, then after the words before.
  const piece = (text: string) => {
    const el = box.current;
    const now = latest.current;
    const at = said.current;
    const start = at ? at.to : el && document.activeElement === el ? el.selectionStart : now.length;
    const end = at ? at.to : el && document.activeElement === el ? el.selectionEnd : now.length;
    const next = insertAt(now, start, end, text);
    latest.current = next.value;
    said.current = { from: at ? at.from : next.caret - text.length, to: next.caret };
    onValue(next.value);
    onSpoken?.(next.value);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(next.caret, next.caret); });
  };
  // All of it read: what was said is tidied or sorted once, as a whole.
  const done = () => {
    const at = said.current;
    said.current = null;
    if (at) onDictated?.(latest.current, at);
  };
  return (
    <span className={dictate ? "dictation-box" : undefined}>
      <textarea ref={box} value={value} onChange={(e) => { onValue(e.target.value); }} {...rest} />
      {dictate && <DictateButton onPiece={piece} onText={done} what={what} />}
    </span>
  );
}

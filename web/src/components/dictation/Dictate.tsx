// The mic beside a text box: click to speak, click again to stop; the words
// appear where the cursor was, to edit. The small EN / BM / 中 button says
// which language is spoken (English unless chosen; remembered here).
import { type TextareaHTMLAttributes, useRef } from "react";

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

export function DictateButton({ onText, what }: { onText: (text: string) => void; what: string }) {
  const d = useDictation(onText);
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
export function DictationTextarea({ value, onValue, dictate, what, onDictated, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string; onValue: (v: string) => void; dictate: boolean; what: string;
  /** Dictated words went in: the box's whole text now, and where the words said are in it. */
  onDictated?: (v: string, said: { from: number; to: number }) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const put = (text: string) => {
    const el = box.current;
    const start = el && document.activeElement === el ? el.selectionStart : value.length;
    const end = el && document.activeElement === el ? el.selectionEnd : value.length;
    const next = insertAt(value, start, end, text);
    onValue(next.value);
    onDictated?.(next.value, { from: next.caret - text.length, to: next.caret });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(next.caret, next.caret); });
  };
  return (
    <span className={dictate ? "dictation-box" : undefined}>
      <textarea ref={box} value={value} onChange={(e) => { onValue(e.target.value); }} {...rest} />
      {dictate && <DictateButton onText={put} what={what} />}
    </span>
  );
}

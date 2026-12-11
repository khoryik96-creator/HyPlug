// A call note's lines, "RFL: wants regional scope", as label and answer.
import type { Note } from "../api/client";
import { formatDay } from "../labels";
import { fullDay, fullWhen, shortWhen } from "./when";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Who made a call and the day it was held (YYYY-MM-DD), from its note's first line, "Call on 8 Nov 2026 by Hafiz":
 * the server writes it when the call was made by someone else, or logged on a later day. Null without one.
 */
export function callHeld(body: string): { on: string; by: string } | null {
  const first = body.trimStart().split("\n")[0]?.trim() ?? "";
  const m = /^Call on (\d{1,2}) ([A-Z][a-z]{2}) (\d{4}) by (.+)$/.exec(first);
  const month = m ? MONTHS.indexOf(m[2] ?? "") + 1 : 0;
  if (!m || month === 0) return null;
  return { on: `${m[3] ?? ""}-${String(month).padStart(2, "0")}-${(m[1] ?? "").padStart(2, "0")}`, by: (m[4] ?? "").trim() };
}

/**
 * A call note's day and who made it, short, with the whole of it on pointing: the day it was held and its caller
 * when its first line says so (logged later, or by someone else), else when it was written and by whom.
 */
export function callWhenWho(note: Note): { text: string; title: string } {
  const held = callHeld(note.body);
  if (!held) return { text: `${shortWhen(note.createdAt)} · ${note.authorName}`, title: fullWhen(note.createdAt) };
  return { text: `${formatDay(held.on)} · ${held.by}`, title: `Call on ${fullDay(held.on)} by ${held.by}; logged by ${note.authorName}, ${fullWhen(note.createdAt)}` };
}

/**
 * A call's lines "RFL: wants regional scope" as label and answer; its "Call on … by …" line is in the header (callHeld).
 * `gap`: a blank line comes before it (the answers end there and the other notes start).
 */
export function callLines(body: string): { label: string | null; text: string; gap: boolean }[] {
  const out: { label: string | null; text: string; gap: boolean }[] = [];
  let gap = false;
  for (const l of body.split("\n")) {
    if (!l.trim()) { gap = out.length > 0; continue; }
    // Up to 60 characters: a section such as "Hiring needs (roles, headcount, seniority)" is a label too.
    const m = /^([^:\n]{1,60}):\s+(.+)$/.exec(l.trim());
    out.push(m ? { label: m[1] ?? null, text: m[2] ?? "", gap } : { label: null, text: l.trim(), gap });
    gap = false;
  }
  if (callHeld(body)) out.shift();
  return out;
}

/** A call note as a short question-and-answer list. */
export function CallQA({ body, found = "" }: { body: string;
  /** What Activity is searched for (lower case): other notes holding it open, so the match shows. */
  found?: string }) {
  return (
    <dl className="call-qa">
      {callRuns(callLines(body)).map((run, i) => (
        run.long ? (
          // Its other notes, where a call's words not sorted into its boxes by the AI are kept (1.175.0): folded away
          // when long, opened on a click.
          <div key={i} className="plain call-unsorted"><dd><Folded label="Other notes" text={run.lines.join("\n")} open={has(run.lines.join("\n"), found)} /></dd></div>
        ) : run.label ? (
          // An answer's label once, with all its lines beside it.
          <div key={i}><dt>{run.label}</dt><dd>{run.lines.map((l, j) => <span key={j} className="call-line">{l}</span>)}</dd></div>
        ) : run.lines.map((l, j) => <div key={`${String(i)}-${String(j)}`} className="plain"><dd>{l}</dd></div>)
      ))}
    </dl>
  );
}

/** Other notes longer than this many characters are folded away (1.175.0). */
export const FOLD_AT = 280;

type Run = { label: string | null; lines: string[]; long: boolean };

/**
 * A call's lines as runs: an answer with the lines it runs on to (an answer of several lines, or words the AI added
 * to it), then the other notes after them run together. Only long other notes are folded. Pure: unit tested.
 */
export function callRuns(lines: { label: string | null; text: string; gap?: boolean }[]): Run[] {
  const out: Run[] = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    // An unlabelled line straight after an answer goes on with that answer; after a blank line it is the other notes.
    if (l.label === null && last && (last.label === null || !l.gap)) last.lines.push(l.text);
    else out.push({ label: l.label, lines: [l.text], long: false });
  }
  for (const r of out) r.long = r.label === null && r.lines.join(" ").length > FOLD_AT;
  return out;
}

/** Whether text holds what is searched for (lower case; nothing searched: no). */
export const has = (text: string, found: string) => found !== "" && text.toLowerCase().includes(found);

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Long words folded under a line saying what they are and how many, opened and closed with a click. */
export function Folded({ label, text, open = false }: { label: string; text: string; open?: boolean }) {
  return (
    <details className="note-folded" open={open}>
      <summary>{label} <span className="muted">· {wordCount(text).toLocaleString()} words</span></summary>
      <p className="pre">{text}</p>
    </details>
  );
}

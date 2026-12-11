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

/** A call's lines "RFL: wants regional scope" as label and answer; its "Call on … by …" line is in the header (callHeld). */
export function callLines(body: string): { label: string | null; text: string }[] {
  const lines = body.split("\n").filter((l) => l.trim());
  if (callHeld(body)) lines.shift();
  return lines.map((l) => {
    // Up to 60 characters: a section such as "Hiring needs (roles, headcount, seniority)" is a label too.
    const m = /^([^:\n]{1,60}):\s+(.+)$/.exec(l.trim());
    return m ? { label: m[1] ?? null, text: m[2] ?? "" } : { label: null, text: l.trim() };
  });
}

/** A call note as a short question-and-answer list. */
export function CallQA({ body }: { body: string }) {
  return (
    <dl className="call-qa">
      {callRuns(callLines(body)).map((run, i) => (
        run.long ? (
          // A call's words kept as spoken, not sorted into its boxes by the AI (1.175.0): folded away, opened on a click.
          <div key={i} className="plain call-unsorted"><dd><Folded label="Call words, not sorted" text={run.lines.join("\n")} /></dd></div>
        ) : run.lines.map((l, j) => (
          run.label ? <div key={`${String(i)}-${String(j)}`}><dt>{run.label}</dt><dd>{l}</dd></div>
            : <div key={`${String(i)}-${String(j)}`} className="plain"><dd>{l}</dd></div>
        ))
      ))}
    </dl>
  );
}

/** More words than this, kept as spoken, are folded away (1.175.0). */
export const FOLD_AT = 280;

type Run = { label: string | null; lines: string[]; long: boolean };

/** A call's lines with its plain (unlabelled) ones run together: a long run is folded. Pure: unit tested. */
export function callRuns(lines: { label: string | null; text: string }[]): Run[] {
  const out: Run[] = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    if (l.label === null && last && last.label === null) last.lines.push(l.text);
    else out.push({ label: l.label, lines: [l.text], long: false });
  }
  for (const r of out) r.long = r.label === null && r.lines.join(" ").length > FOLD_AT;
  return out;
}

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Long words folded under a line saying what they are and how many, opened and closed with a click. */
export function Folded({ label, text }: { label: string; text: string }) {
  return (
    <details className="note-folded">
      <summary>{label} <span className="muted">· {wordCount(text).toLocaleString()} words</span></summary>
      <p className="pre">{text}</p>
    </details>
  );
}

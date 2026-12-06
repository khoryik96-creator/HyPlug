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
      {callLines(body).map((l, i) => (
        l.label ? <div key={i}><dt>{l.label}</dt><dd>{l.text}</dd></div> : <div key={i} className="plain"><dd>{l.text}</dd></div>
      ))}
    </dl>
  );
}

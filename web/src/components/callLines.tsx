// A call note's lines, "RFL: wants regional scope", as headings with their points below.
import type { Note } from "../api/client";
import { formatDay } from "../labels";
import { CallPoints, CallWords, isPoint } from "./CallPoints";
import { NoteText } from "./MentionPicker";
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
export function callWhenWho(note: Pick<Note, "body" | "createdAt" | "authorName">): { text: string; title: string } {
  const held = callHeld(note.body);
  if (!held) return { text: `${shortWhen(note.createdAt)} · ${note.authorName}`, title: fullWhen(note.createdAt) };
  return { text: `${formatDay(held.on)} · ${held.by}`, title: `Call on ${fullDay(held.on)} by ${held.by}; logged by ${note.authorName}, ${fullWhen(note.createdAt)}` };
}

type Line = { label: string | null; text: string; gap: boolean };

/**
 * A call's lines "RFL: wants regional scope" as label and answer; its "Call on … by …" line is in the header (callHeld).
 * A label alone on its line ("RFL:", its points below it) has no text. `gap`: a blank line, or one of dashes, comes
 * before it (the answers end there and the other notes start).
 */
export function callLines(body: string): Line[] {
  const out: Line[] = [];
  let gap = false;
  for (const l of body.split("\n")) {
    const text = l.trim();
    if (/^[-–—*•=_\s]*$/.test(text)) { if (text.length !== 1) gap = out.length > 0; continue; } // "-" alone: a point left empty
    // Up to 60 characters: a section such as "Hiring needs (roles, headcount, seniority)" is a label too. Never a point
    // of a list, which belongs to the answer it stands in ("- Runs the month-end close: yes, with two juniors").
    const m = isPoint(text) ? null : /^([^:\n]{1,60}):(?:\s+(.+))?$/.exec(text);
    out.push(m ? { label: m[1]?.trim() ?? null, text: m[2] ?? "", gap } : { label: null, text, gap });
    gap = false;
  }
  if (callHeld(body)) out.shift();
  return out;
}

/** A call's notes as its summary reads (1.307.1): each label a heading on its own line, all said under it as bullets below. */
export function CallQA({ body, mentions = [], found = "", fold = true, boxed = false }: { body: string;
  /** The teammates tagged in it, highlighted. */
  mentions?: readonly { name: string }[];
  /** What Activity is searched for (lower case): other notes holding it open, so the match shows. */
  found?: string;
  /** Whether its other notes are folded away when long: a reference typed as one text is read whole. */
  fold?: boolean;
  /** In the summary's own box: where they are read in full, not in a card already. */
  boxed?: boolean }) {
  const runs = callRuns(callLines(body));
  const draw = (text: string) => <NoteText body={text} mentions={mentions} />;
  return (
    <div className={`call-notes${boxed && runs.some((r) => r.label !== null) ? " call-summary" : ""}`}>
      {runs.map((run, i) => {
        const points = run.lines.map((l) => l.text), all = points.join("\n");
        // Its other notes, where a call's words not sorted into its boxes by the AI are kept (1.175.0): folded away
        // when long, opened on a click; never where they tag someone, who came to read just that.
        if (run.long && fold && !mentions.some((m) => all.includes(`@${m.name}`))) return <div key={i} className="call-summary-part"><Folded label="Other notes" text={all} open={has(all, found)} /></div>;
        if (run.label !== null) return <CallPoints key={i} heading={run.label} points={points} draw={draw} />;
        // Named where the call pages put them: last, after its answers. Words elsewhere are nobody's answer by name.
        return i > 0 && i === runs.length - 1 ? <CallPoints key={i} heading="Other notes" points={points} draw={draw} /> : <CallWords key={i} lines={run.lines} draw={draw} />;
      })}
    </div>
  );
}

/** Other notes longer than this many characters are folded away (1.175.0). */
export const FOLD_AT = 280;

type Run = { label: string | null; lines: { text: string; gap: boolean }[]; long: boolean };

/**
 * A call's lines as runs: an answer with the lines it runs on to (an answer of several lines, or words the AI added
 * to it), then the other notes after them run together. Only long other notes are folded, never for their points,
 * which the AI, or whoever wrote them, sorted. Pure: unit tested.
 */
export function callRuns(lines: readonly Line[]): Run[] {
  const out: Run[] = [];
  lines.forEach((l, i) => {
    const last = out.at(-1), line = (text: string) => ({ text, gap: l.gap });
    if (l.label !== null && l.text !== "") { out.push({ label: l.label, lines: [line(l.text)], long: false }); return; }
    // A label alone heads what comes below it; with nothing there it is a line like any other.
    if (l.label !== null && lines[i + 1]?.label === null) { out.push({ label: l.label, lines: [], long: false }); return; }
    const text = l.label === null ? l.text : `${l.label}:`;
    // An unlabelled line straight after an answer goes on with that answer; after a blank line it is the other notes.
    if (last && (last.label === null || !l.gap || last.lines.length === 0)) last.lines.push(line(text));
    else out.push({ label: null, lines: [line(text)], long: false });
  });
  for (const r of out) r.long = r.label === null && r.lines.filter((l) => !isPoint(l.text)).map((l) => l.text).join(" ").length > FOLD_AT;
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

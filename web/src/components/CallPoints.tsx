// A heading on its own line and its points as bullets below it: how a full call's summary reads (1.203.0) and,
// from 1.307.1, the notes of every call written up in sections (the owner: "if u look at the summary section, its so
// organized"). One part for both, so they stay alike.
import type { ReactNode } from "react";

import "./call-summary.css";

/** The mark a point was written with ("- ", "• ", "-point"), whose place the list's bullet takes; never a minus ("-5%"). */
const MARK = /^(?:[-–—*]\s+|[-–—](?=\p{L})|[•·▪◦‣●○]\s*)/u;
/** "1. " or "2) ": the number a point was given is kept, in place of a bullet. */
const NUMBERED = /^\d{1,2}[.)]\s/;

/** Whether a line was written as a point of a list. */
export const isPoint = (line: string) => MARK.test(line) || NUMBERED.test(line);
/** A point's own words. */
export const pointText = (line: string) => line.replace(MARK, "");

/** `draw`: how a point's words are drawn (a teammate tagged in them, highlighted). */
export function CallPoints({ heading, points, draw = (text) => text }: { heading: string; points: readonly string[]; draw?: (text: string) => ReactNode }) {
  return <div className="call-summary-part"><h4>{heading}</h4><Points points={points} draw={draw} /></div>;
}

function Points({ points, draw }: { points: readonly string[]; draw: (text: string) => ReactNode }) {
  return <ul>{points.map((p, i) => <li key={i} className={NUMBERED.test(p) ? "numbered" : undefined}>{draw(pointText(p))}</li>)}</ul>;
}

/** Words under no heading: what was written as points as a list, the rest as its own lines, a blank line between them kept. */
export function CallWords({ lines, draw }: { lines: readonly { text: string; gap: boolean }[]; draw: (text: string) => ReactNode }) {
  const parts: { points: boolean; gap: boolean; lines: string[] }[] = [];
  for (const l of lines) {
    const last = parts.at(-1), points = isPoint(l.text);
    if (points && last?.points && !l.gap) last.lines.push(l.text);
    else parts.push({ points, gap: l.gap && last !== undefined, lines: [l.text] });
  }
  return (
    <div className="call-summary-part">
      {parts.map((p, i) => (
        <div key={i} className={p.gap ? "apart" : undefined}>{p.points ? <Points points={p.lines} draw={draw} /> : <p>{draw(p.lines[0] ?? "")}</p>}</div>
      ))}
    </div>
  );
}

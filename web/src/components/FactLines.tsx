// What is kept of a client, a line for each fact (1.297.0): its name at the
// left, what it says beside it, amounts and days standing out. A long list
// shows its first lines, and the rest on a press.
import { Fragment, useState } from "react";

import { type Fact, factsOf, figuresIn } from "./facts";

/** More lines than this show folded, the first of them only. */
const LONG = 14;
const SHOWN = 10;
/** A name longer than this begins its line instead of standing at its left. */
const LONG_NAME = 45;

/** Words with a slash between them ("promoted/converted/redesignated") may go on in the next line there. */
const breakable = (text: string) => text.split(/(?<=\p{L}\/)(?=\p{L})/u).map((s, i) => <Fragment key={i}>{i > 0 && <wbr />}{s}</Fragment>);

/** A text with its figures standing out. */
export function Words({ text }: { text: string }) {
  return <>{figuresIn(text).map((p, i) => (p.figure ? <b key={i}>{p.text}</b> : <Fragment key={i}>{breakable(p.text)}</Fragment>))}</>;
}

type Shown = Fact & { /** Said under the rest: a remark, a condition. */ quiet?: boolean };

/** Lines as they are; `about` is what they are of, for "Show all". */
export function Lines({ lines, about }: { lines: Shown[]; about: string }) {
  const [all, setAll] = useState(false);
  const long = lines.length > LONG;
  return (
    <>
      <ul className="facts">
        {(long && !all ? lines.slice(0, SHOWN) : lines).map((l, i) => (
          <li key={i} className={[l.name && (l.name.length > LONG_NAME ? "run-in" : "named"), l.goesOn && "goes-on", l.quiet && "quiet"].filter(Boolean).join(" ") || undefined}>
            {l.name && <strong>{breakable(l.name)}<span className="visually-hidden">{":\u00a0"}</span></strong>}
            <span><Words text={l.text} /></span>
          </li>
        ))}
      </ul>
      {long && (
        <button type="button" className="link small" aria-expanded={all} aria-label={`${all ? "Show fewer" : `Show all ${String(lines.length)}`}: ${about}`}
          onClick={() => { setAll(!all); }}>{all ? "Show fewer" : `Show all ${String(lines.length)}`}</button>
      )}
    </>
  );
}

/** A benefit's value and, quieter under it, its remarks: a line for each fact. */
export const FactLines = ({ value, remarks, about }: { value?: string | null; remarks?: string | null; about: string }) =>
  <Lines about={about} lines={[...factsOf(value), ...factsOf(remarks).map((f) => ({ ...f, quiet: true }))]} />;

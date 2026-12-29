import { type ReactNode, useState } from "react";

import type { Mark } from "./benefitsFill";

/** What a field said before, longer than this, shows its beginning only: Bola's short lines beside it are what to read. */
const LONG = 160;

function Was({ text, label }: { text: string; label: string }) {
  const [all, setAll] = useState(false);
  const long = text.length > LONG;
  return (
    <> Was: <s className="pre">{long && !all ? `${text.slice(0, LONG).trimEnd()}…` : text}</s>{long && (
      <> <button type="button" className="link small" aria-expanded={all} aria-label={`${all ? "Show less" : "Show all"} of what was there: ${label}`}
        onClick={() => { setAll(!all); }}>{all ? "Show less" : "Show all"}</button></>
    )}</>
  );
}

/** A field Bola filled in (1.249.0): marked, with what it said before (old → new). */
export function BolaMarked({ mark, label, children }: { mark: Mark | undefined; label: string; children: ReactNode }) {
  if (!mark) return <>{children}</>;
  return (
    <span className="bola-filled" data-testid={`bola-filled ${label}`}>
      {children}
      <small className="bola-was"><span className="bola-tag">Bola</span>{mark.added ? " Added under what was there" : mark.was === null ? " New" : <Was text={mark.was} label={label} />}</small>
    </span>
  );
}

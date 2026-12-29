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

/** What a mark says of its field. */
function Said({ mark, label }: { mark: Mark; label: string }) {
  if (mark.kept) return <> Not in what it read</>;
  if (mark.added) return <> Added under what was there{mark.left ? `, without ${mark.left === 1 ? "1 line" : `${String(mark.left)} lines`} there was no room for` : ""}</>;
  return mark.was === null ? <> New</> : <Was text={mark.was} label={label} />;
}

/** A field Bola filled in (1.249.0): marked, with what it said before (old → new); or one it kept, with a press to take what was there away (1.298.0). */
export function BolaMarked({ mark, label, onDrop, children }: { mark: Mark | undefined; label: string; onDrop?: () => void; children: ReactNode }) {
  if (!mark) return <>{children}</>;
  const drop = mark.kept ? "Clear" : mark.added ? "Keep only what Bola read" : null;
  return (
    <span className={mark.kept ? "bola-filled kept" : "bola-filled"} data-testid={`bola-${mark.kept ? "kept" : "filled"} ${label}`}>
      {children}
      <small className="bola-was"><span className="bola-tag">Bola</span><Said mark={mark} label={label} />{onDrop && drop && (
        <> <button type="button" className="link small" aria-label={mark.kept ? `Clear ${label}` : `${drop}: ${label}`} onClick={onDrop}>{drop}</button></>
      )}</small>
    </span>
  );
}

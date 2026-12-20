import { useState } from "react";

import { AdText } from "../AdText";

/** Answers longer than this show folded, with Show more (1.233.0): Bola's chat is a small panel. */
export const FOLD_AT = 420;

/**
 * A Bola answer, folded to its first lines when long so it reads without scrolling, with Show more to
 * see the rest. Bola is asked to keep answers short; this is for the times it does not (or was asked for more).
 */
export function BolaFold({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (text.length <= FOLD_AT) return <AdText text={text} />;
  return (
    <>
      <div className={open ? undefined : "bola-folded"}><AdText text={text} /></div>
      <button type="button" className="bola-more" aria-expanded={open} onClick={() => { setOpen(!open); }}>
        {open ? "Show less" : "Show more"}
      </button>
    </>
  );
}

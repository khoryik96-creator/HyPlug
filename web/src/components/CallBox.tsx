// A box of a call's form, as high as its text. While the AI sorts the call
// (1.291.0), what it has written so far shows in the box, right after what
// the person has there: where it will stand once all of it is done. It is
// only shown: the box's own text stays the person's, to type in as they like,
// and nothing is put into it, saved, or kept with the draft until the whole
// answer has come (onSorted, CallTranscript.tsx).
import type { ComponentProps } from "react";

import "./call-notes-coming.css";
import { addTo } from "./dictation/sortedCall";
import { KeepCaretTextarea } from "./KeepCaretTextarea";

/** `coming`: what the AI has written for this box so far ("" or left out: nothing). */
export function CallBox({ coming = "", ...box }: ComponentProps<typeof KeepCaretTextarea> & { coming?: string | undefined }) {
  const own = coming ? addTo(box.value, coming).slice(0, -coming.length) : ""; // the person's text, and the new line after it
  return (
    <div className="call-box" data-text={box.value}>
      <KeepCaretTextarea {...box} />
      {coming && (
        <div className="call-box-coming" aria-hidden="true">
          <span className="own">{own}</span>
          {coming.split("\n").map((line, i) => <span key={i}>{i > 0 && "\n"}{line}</span>)}
        </div>
      )}
    </div>
  );
}

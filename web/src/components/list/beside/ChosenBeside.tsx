// What can be done with those chosen, in the narrow column beside what is open:
// a dark bar under the list, with an icon on each button.
import type { ReactNode } from "react";

import { CloseIcon } from "../../ActionIcons";

export function ChosenBeside({ count, shown, onClear, children }: {
  count: number;
  /** Those the list shows: how many, whether there are more, whether all of them are chosen, and choosing them. */
  shown: { count: number; more: boolean; all: boolean; onAll: () => void };
  onClear: () => void;
  /** Its buttons (class cvs-do), and what they say. */
  children: ReactNode;
}) {
  return (
    <div className="cvs-chosen" role="group" aria-label="What to do with those chosen">
      <div className="cvs-chosen-top">
        <strong role="status">{count} chosen</strong>
        {!shown.all && shown.count > 0 && <button type="button" className="cvs-all" onClick={shown.onAll}>Select all {shown.count}{shown.more ? " shown" : ""}</button>}
        <button type="button" className="cvs-clear" aria-label="Choose nobody" title="Choose nobody" onClick={onClear}><CloseIcon /></button>
      </div>
      <div className="cvs-dos">{children}</div>
    </div>
  );
}

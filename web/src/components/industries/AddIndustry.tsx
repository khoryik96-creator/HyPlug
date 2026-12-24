// "+ Add" in a candidate's Details: the same list of industries as in the
// forms, with a box to type in on top. It stays open under the row of chips.
import { type RefObject, useLayoutEffect, useRef } from "react";

import type { Names } from "./names";
import { coarse, useIndustryList } from "./useIndustryList";

/** row: the chips' line, which the list stands under as it grows. */
export function AddIndustry({ names, chosen, onToggle, row }: { names: Names; chosen: readonly string[]; onToggle: (id: string) => void; row: RefObject<HTMLElement | null> }) {
  const whole = useRef<HTMLSpanElement>(null), button = useRef<HTMLButtonElement>(null), input = useRef<HTMLInputElement>(null);
  const list = useIndustryList({ names, chosen, onToggle, box: whole, input, anchor: row, from: button });
  const { open } = list;
  useLayoutEffect(() => { if (open && !coarse()) input.current?.focus(); }, [open]);
  return (
    <span ref={whole} className="fav-dropdown-add industry-add" onKeyDown={(e) => { if (list.onEscape(e)) button.current?.focus(); }}>
      <span className="fav-dropdown inline">
        <button ref={button} type="button" className="fav-button" aria-label="Add an industry" aria-haspopup="listbox" aria-expanded={open} onClick={() => { if (open) list.close(); else list.show(); }}>
          <span>+ Add</span><span aria-hidden="true" className="multi-caret">▾</span>
        </button>
      </span>
      {list.view(
        <input {...list.boxProps} className="industry-search" aria-label="Find industries" placeholder="Type to find an industry"
          onChange={(e) => { list.type(e.target.value); }} onKeyDown={list.onKey} />,
      )}
      {list.live}
    </span>
  );
}

// The Industries box: a field like its neighbours, with a chip for each
// industry chosen. Typing in it, or pressing it, opens the list under it.
import { type KeyboardEvent, useRef, useState } from "react";

import type { IndustryChoices } from "../IndustryPicker";
import { useCalmRemovals } from "../calmRemovals";
import { IndustryChip } from "./IndustryChip";
import { type Names, spoken } from "./names";
import { coarse, useIndustryList } from "./useIndustryList";

/** id: the box's, for its label. onToggle: chosen, or taken out again; onCurrent: made the current one. */
export function IndustryBox({ id, names, choices, required, invalid, describedBy, onToggle, onCurrent }: {
  id: string; names: Names; choices: IndustryChoices; required: boolean; invalid: boolean; describedBy: string | undefined;
  onToggle: (id: string) => void; onCurrent: (id: string) => void;
}) {
  const whole = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const [armed, setArmed] = useState(false); // Backspace pressed once: the last chip is marked, the next press takes it out
  const calm = useCalmRemovals();
  const { ids } = choices, last = ids.at(-1);
  const list = useIndustryList({ names, chosen: ids, onToggle: (i) => { setArmed(false); onToggle(i); }, box: whole, input, anchor: box, asWide: true });
  const back = () => { if (!coarse()) input.current?.focus(); };
  const remove = (i: string) => { setArmed(false); list.say(`${spoken(names.get(i))} removed`); onToggle(i); };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Backspace" && !list.text && last !== undefined) {
      if (e.repeat) return; // still held down from clearing the text: that takes no chip out
      if (armed) { remove(last); return; }
      setArmed(true);
      list.say(`Press Backspace again to remove ${spoken(names.get(last))}`);
      return;
    }
    setArmed(false);
    if (list.open) { list.onKey(e); return; }
    if (e.key === "Enter") e.preventDefault(); // a choice is made here, no form is sent
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); list.show(); }
  };
  return (
    <div ref={whole} className="industry-whole" onKeyDown={(e) => { if (list.onEscape(e)) back(); }}>
      <div ref={box} className={`industry-box${list.open ? " open" : ""}${ids.length ? " some" : ""}`} onClickCapture={calm}
        onMouseDown={(e) => {
          if (e.target !== e.currentTarget) return; // the box itself or its arrow, not a chip nor the text
          e.preventDefault();
          if (list.open && !list.text) list.close(); else { back(); list.show(); }
        }}>
        {ids.map((i) => (
          <IndustryChip key={i} name={names.get(i)} mark={ids.length < 2 ? null : i === choices.primaryId ? "current" : "other"} armed={armed && i === last}
            onOpen={list.close} onRemove={() => { remove(i); back(); }}
            onCurrent={() => { list.say(`${spoken(names.get(i))} is now the current one`); onCurrent(i); back(); }} />
        ))}
        <input {...list.boxProps} id={id} aria-required={required || undefined} aria-invalid={invalid || undefined} aria-describedby={describedBy}
          placeholder={ids.length === 0 ? "Choose or type an industry" : list.open ? "Type…" : ""}
          onClick={list.show} onBlur={() => { setArmed(false); }} onChange={(e) => { setArmed(false); list.type(e.target.value); }} onKeyDown={onKey} />
      </div>
      {list.view()}
      {list.live}
    </div>
  );
}

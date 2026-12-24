// One industry chosen, in the Industries box: its short name (the full path is
// the tip) and × to take it out. With several, the current one is filled, and
// another's name offers to make it the current one.
import { useRef, useState } from "react";

import { type Named, spoken } from "./names";
import { soft } from "./useIndustryList";
import { useAway, useMenuPlace } from "./useMenuPlace";

/** name: none for a category no longer in the list. mark: none when it is the only one. armed: Backspace once more takes it out. */
export function IndustryChip({ name, mark, armed, onCurrent, onRemove, onOpen }: {
  name: Named | undefined; mark: "current" | "other" | null; armed: boolean; onCurrent: () => void; onRemove: () => void; onOpen: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLSpanElement>(null), offer = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const called = spoken(name), can = mark === "other" && name !== undefined, open = menu && can;
  const close = () => { setMenu(false); };
  useAway(box, open, close);
  useMenuPlace({ open, close, menu: offer, anchor: box });
  const words = <>
    <span>{soft(name?.short ?? "Removed category")}</span>
    {name?.apart && <small> {name.apart}</small>}{name?.retired && <small> Retired</small>}
  </>;
  return (
    <span ref={box} className={`industry-chip${mark === "current" ? " current" : ""}${armed ? " armed" : ""}`} title={name?.path}
      onKeyDown={(e) => { if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); close(); button.current?.focus(); } }}>
      {can ? (
        <button ref={button} type="button" className="industry-chip-name" aria-haspopup="menu" aria-expanded={open} title={`${name.path}: press to make it the current one`}
          onKeyDown={(e) => { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); onRemove(); } }}
          onClick={() => { onOpen(); setMenu(!open); }}>{words}</button>
      ) : <span className="industry-chip-name">{words}{mark === "current" && <small> Current</small>}</span>}
      <button type="button" className="chip-x" aria-label={`Remove ${called}`} onClick={onRemove}>×</button>
      {open && (
        <div ref={offer} className="industry-offer" role="menu">
          <button type="button" role="menuitem" autoFocus onClick={() => { close(); onCurrent(); }}>Make current</button>
        </div>
      )}
    </span>
  );
}

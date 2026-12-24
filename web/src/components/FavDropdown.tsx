// A dropdown with a search box whose items can be starred: the person's
// favourites sit on top, the rest below, and typing finds any item. Used for
// adding an IT skill, a certification, an industry or a country, and choosing
// a specialization or a source. Only a pick counts: nothing is chosen while typing.
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { type Fav, frozen, splitFavourites, Star, StarFailed } from "./favourites";
import { searchable } from "./searchable";

export type FavChoice = {
  value: string;
  label: string;
  /** Its other names in small letters, "|" between: found by them too ("uae"). */
  also?: string;
};

/** What Enter picks: the item of that very name, else the first that starts with what is typed, else the only one left. */
function best(shown: FavChoice[], words: string): FavChoice | undefined {
  const names = (c: FavChoice) => [c.label, ...(c.also?.split("|") ?? [])].map(searchable);
  return shown.find((c) => names(c).includes(words)) ?? shown.find((c) => searchable(c.label).startsWith(words)) ?? (shown.length === 1 ? shown[0] : undefined);
}

/** Moves a menu that opened past the window's right edge (a button at the end of a narrow row) back inside it.
 *  Its search box has the cursor by now, and the browser may have scrolled the page sideways to show it: that is counted back. */
function stayInside(menu: HTMLElement | null) {
  if (!menu) return;
  menu.style.left = ""; // from where it opens, also when called twice
  const box = menu.getBoundingClientRect();
  const left = box.left + window.scrollX;
  const over = box.right + window.scrollX + EDGE - (document.documentElement.clientWidth || window.innerWidth);
  if (over > 0) menu.style.left = `${String(-Math.min(over, Math.max(left - EDGE, 0)))}px`;
}
const EDGE = 16;

export function FavDropdown({ text, choices, onPick, fav, noun, clear, disabled = false, inline = false, ...aria }: {
  /** What the closed dropdown shows: the choice made, or e.g. "Add an IT skill…". */
  text: ReactNode;
  choices: FavChoice[];
  onPick: (value: string) => void;
  fav?: Fav;
  /** The list's name, plural: "IT skills". */
  noun: string;
  /** A first line that clears the choice (for a single choice), e.g. "—". */
  clear?: string;
  disabled?: boolean;
  /** Small and borderless, for editing in place (a profile's Details). */
  inline?: boolean;
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  // The order when opened: a star clicked now shows at once, but the item
  // moves to the top only the next time (so nothing jumps under the mouse).
  const [order, setOrder] = useState<readonly string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const fallback = useId();
  const menuId = `${aria.id ?? fallback}-menu`;
  // Closed (by a pick, Escape or a click elsewhere), it starts afresh next time.
  const close = () => { setOpen(false); setFilter(""); };
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) { setOpen(false); setFilter(""); } };
    document.addEventListener("mousedown", away);
    return () => { document.removeEventListener("mousedown", away); };
  }, [open]);
  const pick = (v: string) => { onPick(v); close(); };
  const words = searchable(filter);
  const shown = choices.filter((c) => !words || searchable(c.label).includes(words) || (c.also && searchable(c.also).includes(words)));
  const { top, rest } = splitFavourites(shown, (c) => c.value, frozen(fav, order));
  const row = (c: FavChoice) => (
    <li key={c.value} className="fav-row">
      <button type="button" className="fav-pick" onClick={() => { pick(c.value); }}>{c.label}</button>
      {fav && <Star fav={fav} value={c.value} label={c.label} />}
    </li>
  );
  return (
    <div className={`fav-dropdown${inline ? " inline" : ""}`} ref={box} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); close(); button.current?.focus(); } }}>
      <button ref={button} type="button" id={aria.id ?? fallback} className="fav-button" disabled={disabled} aria-haspopup="true" aria-expanded={open}
        aria-controls={open ? menuId : undefined} aria-invalid={aria["aria-invalid"]} aria-describedby={aria["aria-describedby"]} aria-label={aria["aria-label"]}
        onClick={() => { if (open) close(); else { setOrder(fav?.list ?? []); setOpen(true); } }}>
        <span>{text}</span><span aria-hidden="true" className="multi-caret">▾</span>
      </button>
      {open && (
        <div className="fav-menu" id={menuId} ref={stayInside}>
          <input className="multi-filter" type="search" placeholder={`Type to find any of the ${noun}…`} aria-label={`Find ${noun}`}
            value={filter} autoFocus onChange={(e) => { setFilter(e.target.value); }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault(); // never sends the form around it
              const found = words && best([...top, ...rest], words);
              if (found) { pick(found.value); button.current?.focus(); }
            }} />
          <div className="fav-options">
            {clear !== undefined && !words && <ul><li className="fav-row"><button type="button" className="fav-pick muted" onClick={() => { pick(""); }}>{clear}</button></li></ul>}
            {top.length > 0 && <><p className="fav-group">★ Your favourites</p><ul aria-label="Your favourites">{top.map(row)}</ul></>}
            {rest.length > 0 && <>{top.length > 0 && <p className="fav-group">All {noun}</p>}<ul aria-label={`All ${noun}`}>{rest.map(row)}</ul></>}
            {shown.length === 0 && <p className="muted small fav-none">{choices.length === 0 ? `No ${noun} to add.` : "None match."}</p>}
          </div>
          <StarFailed fav={fav} />
          {fav?.ready && fav.list.length === 0 && choices.length > 3 && <p className="muted small fav-tip">Tip: click ☆ to keep one at the top, just for you.</p>}
        </div>
      )}
    </div>
  );
}

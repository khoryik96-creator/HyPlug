// The industries to choose from: the person's favourites, then every industry
// closed, each opening its own subindustries; or what is found by typing. The
// same list under the field of a form (IndustryPicker) and under "+ Add" in a
// candidate's Details (AddIndustry). The cursor stays in the text box: the
// arrow keys move through the list, as the mouse does.
import { type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject, useId, useLayoutEffect, useRef, useState } from "react";

import { Star, StarFailed, useFavourites } from "../favourites";
import { type Names, spoken } from "./names";
import { isPick, looksFor, type Pick, rowsOf } from "./rows";
import { useAway, useMenuPlace } from "./useMenuPlace";

/** A finger, where opening the list must not call up the keyboard. */
export const coarse = () => typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

/** A name that may go on in the next line after its slashes, never inside a word. */
export const soft = (name: string): ReactNode => name.split("/").flatMap((part, n) => (n ? ["/", <wbr key={n} />, part] : [part]));

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 };

/**
 * chosen: marked ✓, a second press takes them out. onToggle: one pressed; the
 * list stays open. box: all that belongs to the list (a click elsewhere closes
 * it). anchor, from, asWide: where it stands (useMenuPlace).
 */
export function useIndustryList({ names, chosen, onToggle, box, input, ...at }: {
  names: Names; chosen: readonly string[]; onToggle: (id: string) => void; box: RefObject<HTMLElement | null>; input: RefObject<HTMLInputElement | null>;
  anchor: RefObject<HTMLElement | null>; from?: RefObject<HTMLElement | null>; asWide?: boolean;
}) {
  const uid = useId();
  const fav = useFavourites().of("industry");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  // The favourites as the list opened: a star pressed shows at once, but no row moves under the mouse.
  const [order, setOrder] = useState<readonly string[]>([]);
  const [folds, setFolds] = useState<{ open: string[]; turned: string }>({ open: [], turned: "" });
  const [lit, setLit] = useState(-1);
  const [onStar, setOnStar] = useState(false);
  const [keys, setKeys] = useState(false); // moved with the arrow keys last: what they do is shown under the list
  const [said, say] = useState("");
  const menu = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const afresh = (typed: string) => { setText(typed); setLit(looksFor(typed) ? 0 : -1); setOnStar(false); };
  const show = () => { if (!open) { setOrder(fav.list); setFolds({ open: [], turned: "" }); setOpen(true); } };
  const close = () => { setOpen(false); setKeys(false); afresh(""); };
  const type = (typed: string) => { afresh(typed); show(); };
  useAway(box, open, close);
  useMenuPlace({ open, close, menu, list, ...at, what: text });

  const rows = open ? rowsOf(names, { typed: text, favourites: order, unfolded: folds.open, chosen }) : [];
  const picks = rows.filter(isPick);
  const active = picks[lit];
  const pick = (id: string) => {
    say(`${spoken(names.get(id))} ${chosen.includes(id) ? "removed" : "added"}`);
    if (text) afresh("");
    onToggle(id);
  };
  const fold = (id: string) => { setFolds((f) => ({ open: f.open.includes(id) ? f.open.filter((x) => x !== id) : [...f.open, id], turned: id })); };
  const star = (id: string) => {
    if (!fav.ready) return;
    say(`${spoken(names.get(id))} ${fav.has(id) ? "is no longer one of your favourites" : "is one of your favourites now"}`);
    fav.toggle(id);
  };
  const press = (row: Pick) => { if (row.fold === undefined) pick(row.id); else fold(row.id); };

  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [open, text]);
  // Moved to with the arrow keys: kept in sight, under the name of its industry (which stays at the top).
  const activeKey = keys ? active?.key : undefined, under = active?.under !== undefined, first = lit === 0;
  useLayoutEffect(() => {
    const all = list.current, row = activeKey === undefined ? null : document.getElementById(`${uid}-${activeKey}`);
    if (!all || !row) return;
    const r = row.getBoundingClientRect(), b = all.getBoundingClientRect(), head = under ? 34 : 0;
    if (first) all.scrollTop = 0;
    else if (r.top < b.top + head) all.scrollTop -= b.top + head - r.top;
    else if (r.bottom > b.bottom) all.scrollTop += r.bottom - b.bottom + 4;
  }, [activeKey, under, first, uid]);
  // An industry just opened shows as many of its rows as the list can hold; one just closed stays in sight.
  useLayoutEffect(() => {
    const all = list.current, row = folds.turned ? document.getElementById(`${uid}-g${folds.turned}`)?.parentElement : null;
    if (!all || !row) return;
    row.style.position = "static"; // where it is, not where it sticks
    const top = row.getBoundingClientRect().top - all.getBoundingClientRect().top;
    row.style.position = "";
    let last: Element = row;
    while (last.nextElementSibling?.classList.contains("under")) last = last.nextElementSibling;
    const need = last.getBoundingClientRect().bottom - all.getBoundingClientRect().bottom;
    if (top < 0) all.scrollTop += top; else if (last !== row && need > 0) all.scrollTop += Math.min(need, top);
  }, [folds, uid]);

  /** The keys the open list takes; Tab and the rest go on as ever. */
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return; // an input method's own Enter and arrows
    const step = STEPS[e.key], atEnd = e.currentTarget.selectionStart === e.currentTarget.value.length;
    const take = () => { e.preventDefault(); if (e.key !== "Enter") setKeys(true); };
    if (step !== undefined) {
      take(); setOnStar(false);
      setLit(Math.max(0, Math.min(picks.length - 1, lit < 0 ? 0 : lit + step)));
    } else if (e.key === "Enter") {
      take();
      if (active) { if (onStar) star(active.id); else press(active); }
    } else if (e.key === "ArrowRight" && active?.fold !== undefined && atEnd) {
      take();
      if (active.fold) setLit(lit + 1); else fold(active.id);
    } else if (e.key === "ArrowRight" && active && atEnd) {
      take(); setOnStar(true);
      say(`Press Enter to ${fav.has(active.id) ? "remove" : "keep"} ${spoken(names.get(active.id))} ${fav.has(active.id) ? "from" : "with"} your favourites`);
    } else if (e.key === "ArrowLeft" && onStar) {
      take(); setOnStar(false);
    } else if (e.key === "ArrowLeft" && active && (active.fold || active.under !== undefined)) {
      take();
      if (active.fold) fold(active.id); else setLit(picks.findIndex((p) => p.key === active.under));
    }
  };
  /** For all that belongs to the list: Escape closes it, and nothing around it. */
  const onEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !open) return false;
    if (e.nativeEvent.isComposing) { e.stopPropagation(); return false; }
    e.preventDefault(); e.stopPropagation(); close();
    return true;
  };

  const row = (r: Pick) => {
    const isLit = active?.key === r.key, name = names.get(r.id), heads = r.fold !== undefined;
    const onClick = (e: MouseEvent) => { if (e.detail < 2) press(r); };
    return (
      <div key={r.key} className={`industry-row${isLit ? " lit" : ""}${r.on ? " on" : ""}${heads ? " head" : ""}${r.under === undefined ? "" : " under"}`}
        onClick={heads ? onClick : undefined /* its whole line opens it, the arrow too */}
        onMouseMove={() => { if (!isLit) { setKeys(false); setOnStar(false); setLit(picks.indexOf(r)); } }}>
        <div id={`${uid}-${r.key}`} role="option" aria-selected={r.on && !heads} className="industry-pick" onClick={heads ? undefined : onClick}>
          <span className="industry-tick" aria-hidden="true">{r.on ? (heads ? "•" : "✓") : ""}</span>
          <span className="industry-name">{soft(r.text)}</span>
          {r.grey && <span className="industry-grey">{" "}{soft(r.grey)}</span>}
          {heads && <span className="visually-hidden">{r.on ? ", has your choice" : ""}, {r.fold ? "open" : "closed"}</span>}
        </div>
        {heads ? <span className={`industry-turn${r.fold ? " down" : ""}`} aria-hidden="true" />
          : <Star fav={fav} value={r.id} label={spoken(name)} inList={{ lit: isLit && onStar, onPress: () => { star(r.id); } }} />}
      </div>
    );
  };
  /** top: above the list, in the same card. */
  const view = (top?: ReactNode) => open && (
    <div ref={menu} className="industry-menu">
      {top}
      <div ref={list} id={`${uid}-list`} className="industry-list" role="listbox" aria-label="Industries" aria-multiselectable="true" tabIndex={-1}
        onMouseDown={(e) => { if (!coarse()) e.preventDefault(); /* the cursor stays in the box */ }}>
        {rows.map((r) => {
          if (!isPick(r)) return <p key={r.head} className="fav-group industry-group" role="presentation">{r.head}</p>;
          if (r.under !== undefined) return null; // with its industry, whose name stays at the top while they go by
          return r.fold ? <div key={r.key} role="presentation">{[r, ...picks.filter((p) => p.under === r.key)].map(row)}</div> : row(r);
        })}
      </div>
      {picks.length === 0 && <p className="muted small industry-none">Nothing by that name. Try another word.</p>}
      {keys && (
        <p className="industry-keys" aria-hidden="true">
          <span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> {active?.fold === undefined ? "choose" : "open"}</span>
          <span><kbd>→</kbd> {active?.fold === undefined ? "star" : "open"}</span><span><kbd>Esc</kbd> close</span>
        </p>
      )}
      <StarFailed fav={fav} />
    </div>
  );
  const boxProps = {
    ref: input, type: "search", role: "combobox", autoComplete: "off", spellCheck: false, value: text,
    "aria-autocomplete": "list", "aria-expanded": open, "aria-controls": open ? `${uid}-list` : undefined,
    "aria-activedescendant": open && active ? `${uid}-${active.key}` : undefined,
  } as const;
  return { open, show, close, text, type, say, onKey, onEscape, boxProps, view, live: <span className="visually-hidden" aria-live="polite">{said}</span> };
}

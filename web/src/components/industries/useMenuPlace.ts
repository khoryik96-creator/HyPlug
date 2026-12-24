// Where the industries' list stands: under its field, or above it where there
// is more room, always whole and inside the window. It is shown over
// everything (the browser's popover), so no dialog, pane or card around the
// field can cut it off; it stays part of the field for the keyboard.
import { type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";

/** Between the field and its list; and what stays free at the window's edges. */
const GAP = 5, EDGE = 8;
/** Room enough to choose from: with less below the field, the list goes where there is more. */
const ENOUGH = 200;
/** A line of the field: one more line of chips makes it higher than this. */
const ONE_LINE = 46;

interface Place {
  up: boolean; left: number; top: number; bottom: number;
  /** The most it may be high: less once the field grew over its top. */
  cap: number;
  /** How high it stays, above the field with a box to type in on top: that box is not to move while the list gets shorter (0: as high as its rows). */
  high: number;
  /** The field and the window as they were then: when they change, it is placed again. */
  field: DOMRect; view: ReturnType<typeof seen>;
}

/** What of the window can be seen (less while a phone's keyboard is up). */
function seen() {
  const v = window.visualViewport;
  const top = v?.offsetTop ?? 0, left = v?.offsetLeft ?? 0;
  return { top, left, bottom: top + (v?.height ?? window.innerHeight), right: left + (v?.width ?? window.innerWidth) };
}

/** Whether any of an element can be seen where it scrolls. */
function inSight(el: Element): boolean {
  const at = el.getBoundingClientRect();
  let { top, bottom } = seen();
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (!/auto|scroll|hidden/.test(getComputedStyle(p).overflowY)) continue;
    const box = p.getBoundingClientRect();
    top = Math.max(top, box.top);
    bottom = Math.min(bottom, box.bottom);
  }
  return at.bottom > top && at.top < bottom;
}

/** While its list is open a field gets no lower again (its chips stay at the top); let go of, it is as low as they are. */
function hold(field: HTMLElement, open: boolean) {
  if (open && field.offsetHeight <= ONE_LINE) return;
  field.style.minHeight = open ? `${String(field.offsetHeight)}px` : "";
  field.style.alignContent = open ? "flex-start" : "";
}

interface Parts { menu: HTMLElement; /** The part of it that scrolls (none: it is small). */ list: HTMLElement | null; anchor: HTMLElement; from: HTMLElement; asWide: boolean }

/**
 * Puts the menu where it belongs, given where it was (null: as it opens). A
 * field that stayed where it was and only got more lines leaves each row of
 * the list where it is on the screen.
 */
function put({ menu, list, anchor, from, asWide }: Parts, was: Place | null): Place {
  const a = anchor.getBoundingClientRect(), view = seen();
  const stayed = was !== null && was.field.top === a.top && was.field.left === a.left && was.field.width === a.width;
  if (asWide) menu.style.width = `${String(a.width)}px`;
  if (!was) { menu.style.removeProperty("--room"); menu.style.height = ""; menu.classList.remove("steady"); }
  const rest = list ? menu.offsetHeight - list.offsetHeight : 0;
  const below = view.bottom - EDGE - a.bottom - GAP, above = a.top - GAP - view.top - EDGE;
  const up = was ? was.up : below < Math.min(menu.offsetHeight, ENOUGH) && above > below;
  const grown = stayed && !up ? Math.max(0, a.bottom - was.field.bottom) : 0;
  const top = stayed && !up ? was.top + grown : a.bottom + GAP, bottom = a.top - GAP;
  let cap = was && grown ? was.bottom - was.top - grown : was?.cap ?? Infinity; // its lower edge stays, and so does each row
  if (cap - rest < 90) cap = Infinity; // hardly a row left: it moves after all
  menu.style.setProperty("--room", `${String(Math.max(90, Math.min(up ? above : view.bottom - EDGE - top, cap) - rest))}px`);
  if (!was && up && list && list !== menu.firstElementChild) menu.classList.add("steady"); // its rows as high as they can be
  const high = was ? was.high : menu.classList.contains("steady") ? menu.offsetHeight : 0;
  if (high) menu.style.height = `${String(Math.min(high, above))}px`;
  const left = stayed ? was.left : Math.max(view.left + EDGE, Math.min(from.getBoundingClientRect().left, view.right - EDGE - menu.offsetWidth));
  menu.style.left = `${String(left)}px`;
  menu.style.top = up ? "auto" : `${String(top)}px`;
  menu.style.bottom = up ? `${String(document.documentElement.clientHeight - bottom)}px` : "auto";
  if (list && grown && cap !== Infinity) list.scrollTop += grown;
  const now = menu.getBoundingClientRect();
  return { up, left, cap, high, top: now.top, bottom: now.bottom, field: a, view };
}

/**
 * menu: shown while open, `list` the part of it that scrolls. anchor: what it
 * stands under, whose left edge it takes, or that of `from`. asWide: as wide
 * as the anchor. what: changes when the list shows something else, so what was
 * under the mouse is gone anyway; otherwise, while the field grows by the
 * chips chosen, each row stays where it is on the screen: the field's new line
 * covers the list's top, and the field is never lower again until it closes.
 * close: when the field has scrolled out of sight.
 */
export function useMenuPlace({ open, close, menu, list, anchor, from = anchor, asWide = false, what = "" }: {
  open: boolean; close: () => void; menu: RefObject<HTMLElement | null>; list?: RefObject<HTMLElement | null>; anchor: RefObject<HTMLElement | null>;
  from?: RefObject<HTMLElement | null>; asWide?: boolean; what?: string;
}) {
  const place = useRef<Place | null>(null);
  const shows = useRef(what);
  const parts = (): Parts | null => (menu.current && anchor.current
    ? { menu: menu.current, list: list?.current ?? null, anchor: anchor.current, from: from.current ?? anchor.current, asWide } : null);

  useLayoutEffect(() => {
    const m = menu.current, field = anchor.current;
    if (!open || !m || !field) return;
    if (typeof m.showPopover === "function") { m.popover = "manual"; m.showPopover(); }
    return () => { place.current = null; hold(field, false); };
  }, [open, menu, anchor]);

  // After every change while it is open: the first places it, the others keep it still.
  useLayoutEffect(() => {
    const p = open ? parts() : null;
    if (!p) return;
    const was = place.current, other = shows.current !== what;
    shows.current = what;
    if (p.list) hold(p.anchor, true);
    place.current = put(p, was && other ? { ...was, cap: Infinity } : was);
  });

  // The page scrolls, something above the field comes or goes, a pane or a phone's keyboard opens: the list goes with its field.
  const follow = useEffectEvent(() => {
    const p = parts(), was = place.current;
    if (!p || !was) return;
    const a = p.anchor.getBoundingClientRect(), view = seen();
    const same = (["top", "left", "bottom", "right"] as const).every((side) => was.field[side] === a[side] && was.view[side] === view[side]);
    if (same) return;
    if (inSight(p.anchor)) place.current = put(p, was.view.bottom - was.view.top === view.bottom - view.top ? was : null);
    else close();
  });
  useEffect(() => {
    if (!open) return;
    let frame = requestAnimationFrame(function look() { follow(); frame = requestAnimationFrame(look); });
    return () => { cancelAnimationFrame(frame); };
  }, [open]);
}

/**
 * Closes when the person goes elsewhere: a click outside `box`, or Tab out of
 * it. Not already as the mouse goes down: the field gets lower as it closes,
 * and the button being pressed below it would slip away from under the mouse.
 */
export function useAway(box: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const left = useEffectEvent(close);
  useEffect(() => {
    if (!open) return;
    let pressing = false, fromInside = false; // text marked from the box outwards is no click elsewhere
    const outside = (e: Event) => e.target instanceof Node && e.target.isConnected && !box.current?.contains(e.target);
    const down = (e: Event) => { pressing = true; fromInside = !outside(e); };
    const up = () => { pressing = false; };
    const click = (e: Event) => { if (outside(e) && !fromInside) left(); fromInside = false; };
    const focus = (e: Event) => { if (!pressing && outside(e)) left(); };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    document.addEventListener("click", click, true);
    document.addEventListener("focusin", focus);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("focusin", focus);
    };
  }, [open, box]);
}

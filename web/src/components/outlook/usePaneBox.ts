// The email pane's small boxes: how an imported CV went, Move to, More actions
// and the reactions. The pane and its message list scroll, and cut off what
// runs out of them (docked and narrow, all but the last word of an imported
// CV's box was lost), so a box is placed against the window, as Menu.tsx's list
// is: under its button, or above it near the lower edge, and inside the pane.
// A press elsewhere closes it (in the message too), and so does Escape.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Room between a box and its button, and between it and the edges (px). */
const GAP = 4, EDGE = 8;
/** The top bar, kept clear by a box that opens above its button (px). */
const TOP = 64;
const px = (n: number) => `${String(n)}px`;

/** From the button's left edge, or up to its right edge when there is no room for that; then moved into the pane. Gives the button's place. */
function place(button: Element, box: HTMLElement) {
  const by = button.getBoundingClientRect(), scrolledTo = box.scrollTop;
  const below = window.innerHeight - EDGE - by.bottom - GAP, above = by.top - GAP - TOP;
  box.style.maxHeight = ""; // measured whole, not as high as the room it had the last time
  const { height } = box.getBoundingClientRect(), up = height > below && above > below, room = up ? above : below;
  Object.assign(box.style, {
    maxHeight: height > room ? px(room) : "",
    top: up ? "auto" : px(by.bottom + GAP), bottom: up ? px(window.innerHeight - by.top + GAP) : "auto",
  });
  const { width } = box.getBoundingClientRect(); // now, with the scroll bar it may have got
  // What scrolls with the button, then the whole mail pane (for a box wider than that), then the window.
  const around = [button.closest(".outlook-reading, .outlook-messages"), button.closest(".outlook-workspace"), document.documentElement]
    .flatMap((el) => (el ? [el.getBoundingClientRect()] : []));
  let x = by.left + width + EDGE <= (around[0]?.right ?? 0) ? by.left : by.right - width;
  for (const { left, right } of around) x = Math.max(left + EDGE, Math.min(x, right - EDGE - width));
  box.style.left = px(x);
  box.scrollTop = scrolledTo; // measuring it whole scrolled it back
  return by;
}

/** root holds the button, first, and its box, last (a details, or an element of its own). */
export function usePaneBox<T extends HTMLElement>() {
  const root = useRef<T>(null);
  const stood = useRef<DOMRect>(null); // the button, when the box was last placed
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { // each time it is drawn: what it says changes as an import goes on
    const button = root.current?.firstElementChild, box = root.current?.lastElementChild;
    if (open && button && box instanceof HTMLElement) stood.current = place(button, box);
  });
  useEffect(() => {
    const button = root.current?.firstElementChild;
    if (!open || !(button instanceof HTMLElement)) return;
    const close = () => { setOpen(false); };
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) close(); };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation(); // the box alone, not the pane or the file previewed beside the message
      close();
      button.focus();
    };
    // Scrolling the pane would leave it behind; the box itself and the page beside the pane may scroll.
    const scrolled = (e: Event) => {
      const was = stood.current, now = button.getBoundingClientRect();
      if (!root.current?.contains(e.target as Node) && (now.left !== was?.left || now.top !== was.top)) close();
    };
    // A press in the message is not heard here (a frame of its own): the keys go to it, the page only loses them.
    let later: ReturnType<typeof setTimeout> | undefined;
    const intoMessage = () => { later = setTimeout(() => { if (document.activeElement instanceof HTMLIFrameElement) close(); }, 0); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    window.addEventListener("scroll", scrolled, { capture: true, passive: true });
    window.addEventListener("resize", close);
    window.addEventListener("blur", intoMessage);
    return () => {
      clearTimeout(later);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape, true);
      window.removeEventListener("scroll", scrolled, { capture: true });
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", intoMessage);
    };
  }, [open]);
  return { root, open, setOpen };
}

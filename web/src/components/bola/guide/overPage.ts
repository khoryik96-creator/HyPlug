// Bola out over the page, in a tutorial (1.266.0) or a dance (1.268.0): the
// layer it is drawn in, and where its place is.
import { useLayoutEffect, useState } from "react";

import type { Vec } from "../bolaThrow";
import { topDialog } from "./findTarget";

/** Whether the person asked their computer for less movement. */
export const calm = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where Bola is when it is not out: its ball, or its orb on the folded chat (the centre). */
export function homeNow(): Vec {
  const el = document.querySelector(".bola-ball:not(.floating)") ?? document.querySelector(".bola-ball, .bola-chat .bola-orb");
  const r = el?.getBoundingClientRect();
  return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: window.innerWidth / 2, y: 28 };
}

/** An element over everything on the page, to draw in; gone with the component. */
export function useOverPage(className: string): HTMLDivElement {
  const [place] = useState(() => {
    const el = document.createElement("div");
    el.className = className;
    el.popover = "manual";
    return el;
  });
  useLayoutEffect(() => {
    // Over everything, a dialog that has the screen too: nothing outside one can be pressed, so the words go in it.
    const raise = () => {
      const host = topDialog() ?? document.body;
      if (place.parentNode === host && place.isConnected) return;
      host.append(place);
      if (typeof place.showPopover === "function") place.showPopover();
    };
    raise();
    const often = window.setInterval(raise, 150);
    // A press on Bola's words is not a press elsewhere on the page: an open menu or form stays open under them.
    const own = (e: Event) => { e.stopPropagation(); };
    for (const kind of ["pointerdown", "mousedown", "click"]) place.addEventListener(kind, own);
    return () => { window.clearInterval(often); place.remove(); };
  }, [place]);
  return place;
}

import { useEffect, useRef } from "react";

/** Where ← and → mean something else: something typed or chosen from, a window over the page, a pane beside it. */
const OWN = "input, textarea, select, [contenteditable]:not([contenteditable='false']), dialog, [role='dialog'], [role='menu'], .menu-list, .calendar-dock, .mail-dock, .bola-beside, .bola-chat";

/** ← and → go through the list from anywhere on the page. */
export function useBesideKeys(active: boolean, step: (by: 1 | -1) => void) {
  const act = useRef(step);
  useEffect(() => { act.current = step; });
  useEffect(() => {
    if (!active) return undefined;
    const press = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const on = e.target instanceof Element ? e.target : document.body;
      if (on.closest(OWN) || document.querySelector("dialog[open]")) return;
      const paper = on.closest(".cv-pages");
      if (paper && paper.scrollWidth > paper.clientWidth) return; // a CV wider than its space is moved sideways with them
      e.preventDefault();
      act.current(e.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", press);
    return () => { window.removeEventListener("keydown", press); };
  }, [active]);
}

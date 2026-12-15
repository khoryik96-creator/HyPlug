// The Today list shows five rows at a time; the rest scroll within it (the
// owner: "today's list cap it to 5 with a vertical scroller"). Rows are of
// different heights (a call's numbers open under its row), so the list is
// measured, not given a fixed height.
import { type RefObject, useLayoutEffect } from "react";

export const SHOWN_ROWS = 5;

/** The height that shows a list's first n rows (its children), from the
 * list's top: the list is positioned, so a row's offsetTop counts from it.
 * "" when every row fits. */
export function rowsHigh(list: HTMLElement, n = SHOWN_ROWS): string {
  const last = list.children[n - 1];
  if (list.children.length <= n || !(last instanceof HTMLElement)) return "";
  return `${String(last.offsetTop + last.offsetHeight)}px`;
}

/** Keeps the list n rows high (and no higher than 60% of the screen: on a
 * phone five rows are taller than it) as its rows come, go and change size, and marks
 * it (data-capped) so only then does it scroll; a row's menu then opens
 * upwards when it would be cut off at the list's foot (TodayMenu). */
export function useRowsHigh(ref: RefObject<HTMLElement | null>, rows: unknown, n = SHOWN_ROWS) {
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const fit = () => {
      const high = rowsHigh(list, n);
      list.style.setProperty("--rows-high", high); // today.css: no more than 60% of the screen (on a phone five rows are taller)
      list.toggleAttribute("data-capped", high !== "");
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(fit); // the rows, not the list: its own height is what fit sets
    for (const row of list.children) watch.observe(row);
    return () => { watch.disconnect(); };
  }, [ref, rows, n]);
}

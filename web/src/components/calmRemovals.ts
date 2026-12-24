import { type MouseEvent, useCallback, useRef } from "react";

/** How long after a removal another press at the same row counts as the second half of a double click. */
const CALM_MS = 500;

/**
 * For a row of chips (its onClickCapture): right after one's × is pressed the
 * next chip slides under the finger, so a second press at the row within half
 * a second does nothing. The keyboard is not slowed down (its clicks have no
 * count).
 */
export function useCalmRemovals() {
  const removed = useRef(-Infinity);
  return useCallback((e: MouseEvent) => {
    if (e.detail === 0) return;
    if (Date.now() - removed.current < CALM_MS) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.target instanceof Element && e.target.closest(".chip-x")) removed.current = Date.now();
  }, []);
}

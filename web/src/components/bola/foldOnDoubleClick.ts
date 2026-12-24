import { type MouseEvent, useRef } from "react";

/** What a click is for something else on: pressed, opened or written in. */
const TAKEN = "a, button, input, textarea, select, label, summary, .bola-pill, [contenteditable]";

/** Whether the double click stands on the word it picked. On an empty place a browser picks the nearest word as well. */
function onWord(x: number, y: number): boolean {
  const picked = window.getSelection();
  if (!picked || picked.isCollapsed || !picked.toString().trim()) return false;
  return [...picked.getRangeAt(0).getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
}

/**
 * A double click on Bola's open chat folds it to its small bar (1.261.15), as
 * one on the ball opens it: on the chat's top or any empty place in it. One on
 * a word picks the word, to copy it; buttons, links and the question box keep
 * theirs. Both clicks must land on the open chat: the small bar opens with the
 * first of two, and the second must not fold it again.
 */
export function useFoldOnDoubleClick(open: boolean, fold: () => void) {
  const meant = useRef(false); // the first of the two clicks was for the open chat itself
  const forChat = (e: MouseEvent) => e.currentTarget.contains(e.target as Node) && !(e.target as Element).closest(TAKEN);
  return {
    onMouseDownCapture: (e: MouseEvent) => { if (e.detail < 2) meant.current = open && forChat(e); },
    onDoubleClick: (e: MouseEvent) => {
      if (!open || !meant.current || !forChat(e) || onWord(e.clientX, e.clientY)) return;
      window.getSelection()?.removeAllRanges(); // the word nearest to the empty place
      fold();
    },
  };
}

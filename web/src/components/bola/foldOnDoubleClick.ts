import { type MouseEvent, useEffect, useRef } from "react";

/** What a click is for something else on: pressed, opened or written in. */
const TAKEN = "a, button, input, textarea, select, label, summary, .bola-pill, [contenteditable]";
/** Still on a line of words, in pixels around it: more than half the gap to the next line. */
const NEAR = 6;

/**
 * Whether the mouse is on a message's words, between two words and two lines
 * too: a double click there picks a word, a third click the paragraph. (What
 * was picked does not tell: beside the words a browser picks the nearest one.)
 */
function onWords({ target, clientX: x, clientY: y }: MouseEvent): boolean {
  const under = target as Element;
  if (!under.closest(".bola-chat-body")) return false; // the chat's top and the hint: their words cannot be picked
  const words = document.createTreeWalker(under, NodeFilter.SHOW_TEXT);
  const lines = document.createRange();
  while (words.nextNode()) {
    lines.selectNodeContents(words.currentNode);
    if ([...lines.getClientRects()].some((r) => x >= r.left - NEAR && x <= r.right + NEAR && y >= r.top - NEAR && y <= r.bottom + NEAR)) return true;
  }
  return false;
}

/**
 * A double click on Bola's open chat folds it to its small bar (1.261.15), as
 * one on the ball opens it: on the chat's top or any empty place in it. On a
 * message's words it picks a word, to copy it; buttons, links and the question
 * box keep theirs. Both clicks must land on the open chat: the small bar opens
 * with the first of two, and the second must not fold it again.
 */
export function useFoldOnDoubleClick(open: boolean, fold: () => void) {
  const meant = useRef(false); // the first of the two clicks was for the open chat itself
  const second = useRef({ x: 0, y: 0 }); // where the second went down
  useEffect(() => { meant.current = false; }, [open]); // just opened (by a double tap on the ball, say): not clicked yet
  const forChat = (e: MouseEvent) => e.currentTarget.contains(e.target as Node) && !(e.target as Element).closest(TAKEN);
  return {
    onMouseDownCapture: (e: MouseEvent) => {
      if (e.detail < 2) meant.current = open && forChat(e);
      else if (onWords(e)) meant.current = false; // picks words, wherever the mouse lets go
      second.current = { x: e.clientX, y: e.clientY };
    },
    onDoubleClick: (e: MouseEvent) => {
      if (!open || !meant.current || !forChat(e) || onWords(e)) return;
      if (Math.hypot(e.clientX - second.current.x, e.clientY - second.current.y) > NEAR) return; // drawn over words, to pick them
      const picked = window.getSelection();
      if (picked && e.currentTarget.contains(picked.anchorNode)) picked.removeAllRanges(); // the word nearest to the empty place
      fold();
    },
  };
}

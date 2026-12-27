// Selecting the words of a drawn page: each run of letters is an element of
// its own there, so a pointer between two lines would make the selection jump
// to the end of the page. An empty element (.cv-end) is kept beside the words
// selected last, under the pointer wherever there are no letters: a selection
// grows no further than the pointer.
import { type RefObject, useEffect } from "react";

/** Put after a page's words once they are placed. */
export function endOfWords(): HTMLElement {
  const end = document.createElement("div");
  end.className = "cv-end";
  return end;
}

export function useSteadySelection(area: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let before: Range | null = null;
    const changed = () => {
      const chosen = document.getSelection();
      const range = chosen && chosen.rangeCount > 0 && !chosen.isCollapsed ? chosen.getRangeAt(0) : null;
      for (const words of area.current?.querySelectorAll<HTMLElement>(".cv-words") ?? []) {
        const on = range?.intersectsNode(words) ?? false;
        words.classList.toggle("selecting", on);
        const end = words.querySelector(".cv-end");
        if (!on && end && end !== words.lastElementChild) words.append(end);
      }
      if (!range) { before = null; return; }
      // Which side of the selection moves: the end, or (dragged upwards) the start.
      const upwards = before !== null && (range.compareBoundaryPoints(Range.END_TO_END, before) === 0 || range.compareBoundaryPoints(Range.START_TO_END, before) === 0);
      before = range.cloneRange();
      const edge = upwards ? range.startContainer : range.endContainer;
      const letters = edge instanceof Element ? edge : edge.parentElement;
      const words = letters?.closest(".cv-words");
      const end = words?.querySelector(".cv-end");
      if (letters && end && letters !== words && letters !== end) {
        if (upwards) letters.before(end); else letters.after(end);
      }
    };
    document.addEventListener("selectionchange", changed);
    return () => { document.removeEventListener("selectionchange", changed); };
  }, [area]);
}

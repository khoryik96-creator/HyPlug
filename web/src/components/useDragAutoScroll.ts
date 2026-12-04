// Scrolling while dragging (1.123.1): the browser's own drag barely scrolls
// the page (and Chrome on Windows takes no mouse wheel during a drag), so a
// block could not be dragged past the screen. While a drag is on, holding it
// near the top or bottom of the window scrolls the page that way, faster the
// nearer the edge.
import { useEffect } from "react";

/** How near the edge (px) scrolling starts, and its most per frame. */
export const EDGE = 90;
export const MAX_STEP = 22;

/** How far to scroll this frame for a pointer at y in a window this high: up (less than 0), down, or not (0). */
export function edgeStep(y: number, height: number): number {
  if (y < EDGE) return -Math.ceil(MAX_STEP * (1 - Math.max(0, y) / EDGE));
  if (y > height - EDGE) return Math.ceil(MAX_STEP * (1 - Math.max(0, height - y) / EDGE));
  return 0;
}

/** Browsers send dragover every ~50 ms while over the page: longer silence means it has left. */
export const QUIET_MS = 300;

/** Scrolls the window while active (a drag is on) and the dragged thing is held near its top or bottom. */
export function useDragAutoScroll(active: boolean) {
  useEffect(() => {
    if (!active) return undefined;
    let y = -1;
    let at = 0; // when the drag was last over the page: out of the window, it is over nothing (no dragover)
    let frame = 0;
    const over = (e: DragEvent) => { y = e.clientY; at = performance.now(); };
    const left = (e: DragEvent) => { if (!e.relatedTarget) y = -1; }; // out of the window: no more scrolling
    const tick = () => {
      const step = y >= 0 && performance.now() - at < QUIET_MS ? edgeStep(y, window.innerHeight) : 0;
      if (step !== 0) window.scrollBy(0, step);
      frame = requestAnimationFrame(tick);
    };
    document.addEventListener("dragover", over);
    document.addEventListener("dragleave", left);
    frame = requestAnimationFrame(tick);
    return () => {
      document.removeEventListener("dragover", over);
      document.removeEventListener("dragleave", left);
      cancelAnimationFrame(frame);
    };
  }, [active]);
}

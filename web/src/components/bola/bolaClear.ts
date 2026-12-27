// Bola's ball steps aside (1.240.0). Thrown, it rests where it was let go, but
// it never sits on the page's own controls or words: on a company's page it
// covered the "Owner:" label. It is shown at the nearest spot that covers
// none of them (the spot it was let go at is kept, and it goes back there once
// that is free), looked at again whenever the page changes under it.
import { ballSize } from "./bolaSize";
import { type Box, type Vec, clampTo } from "./bolaThrow";

export type Rect = { left: number; top: number; right: number; bottom: number };

const GAP = 6; // px kept clear around the ball
const STEP = 8; // px between the spots tried
const FARTHEST = 400; // px: no free spot nearer, and it stays where it was let go

const covers = (p: Vec, r: Rect, ball: number) => p.x - GAP < r.right && p.x + ball + GAP > r.left && p.y - GAP < r.bottom && p.y + ball + GAP > r.top;

/**
 * The nearest spot to p (its top left), inside the window and not above `top` (the bars kept at the top), where the
 * ball covers none of the rects: p itself when it covers none; p when there is no such spot anywhere.
 */
export function clearOf(p: Vec, rects: Rect[], box: Box, top = 0): Vec {
  const start = clampTo(p, box);
  // Only what is near enough to matter: the square every spot tried lies in.
  const ball = ballSize(), reach = FARTHEST + ball + GAP;
  const near = rects.filter((r) => r.right > start.x - reach && r.left < start.x + reach && r.bottom > start.y - reach && r.top < start.y + reach);
  const free = (q: Vec) => q.y >= top && !near.some((r) => covers(q, r, ball));
  if (free(start)) return start;
  const best: { at: Vec | null; d: number } = { at: null, d: Infinity };
  const tryAt = (dx: number, dy: number) => {
    const q = clampTo({ x: start.x + dx, y: start.y + dy }, box);
    const d = Math.hypot(q.x - start.x, q.y - start.y);
    if (d < best.d && free(q)) { best.at = q; best.d = d; }
  };
  // Square rings around p, nearer first (each ring's edge only); once a free spot is found, the rings that may still
  // hold a nearer one.
  for (let radius = STEP; radius <= Math.min(FARTHEST, Math.ceil(best.d * Math.SQRT2)); radius += STEP) {
    for (let d = -radius; d <= radius; d += STEP) { tryAt(d, -radius); tryAt(d, radius); }
    for (let d = -radius + STEP; d < radius; d += STEP) { tryAt(-radius, d); tryAt(radius, d); }
  }
  return best.at ?? start;
}

const CONTROLS = "a[href], button, input, select, textarea, label, summary, [role='button'], [role='tab'], [role='link'], [role='checkbox'], [contenteditable='true']";
/** Bola's own ball, chat and bubble. */
export const BOLA_OWN = ".bola-ball, .bola-chat, .bola-bubble, .bola-trail";
// Bola itself and the top bar it goes home to are not the page's.
const NOT_PAGE = `${BOLA_OWN}, .topbar`;

const shown = (r: DOMRect | Rect, box: Box) => r.right > r.left && r.bottom > r.top && r.bottom > 0 && r.top < box.h && r.right > 0 && r.left < box.w;

/** Where the page's controls and words are in the window now: a control's box, and each line of words. */
export function pageRects(box: Box): Rect[] {
  const out: Rect[] = [];
  const add = (r: DOMRect | Rect) => { if (shown(r, box)) out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }); };
  const range = typeof document.createRange === "function" ? document.createRange() : null;
  for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
    if (el.closest(NOT_PAGE)) continue;
    if (el.matches(CONTROLS)) { add(el.getBoundingClientRect()); continue; }
    if (el.closest(CONTROLS)) continue; // inside a control: its box counts
    const words = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "");
    if (words.length === 0) continue;
    // Each line the words take (a browser); where lines cannot be measured, the element's box.
    const lines = range && typeof range.getClientRects === "function"
      ? words.flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()]; }) : [];
    if (lines.length > 0) lines.forEach(add);
    else add(el.getBoundingClientRect());
  }
  return out;
}

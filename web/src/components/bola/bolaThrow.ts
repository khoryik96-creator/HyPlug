// Throwing Bola's ball (1.221.0): pure motion, no DOM. The ball is dragged
// out of the top bar and let go; it flies on at the speed it was thrown,
// slows down, bounces off the window's edges and comes to rest.

import { ballSize } from "./bolaSize";

export type Vec = { x: number; y: number };
export type Sample = Vec & { t: number }; // where the pointer was, and when (ms)
export type Box = { w: number; h: number }; // the window

export const EDGE = 8; // how close to the window's edge it may come, px
export const DRAG_FROM = 6; // px the pointer moves before a press becomes a drag
const SAMPLE_MS = 80; // the throw's speed is the pointer's over its last 80 ms
const MAX_SPEED = 3.5; // px per ms: a hard flick, not off into nowhere
const SLOW_MS = 320; // the ball's speed falls to about a third every 320 ms
const BOUNCE = 0.55; // of its speed kept off an edge
const REST = 0.03; // px per ms: slower than this, it has stopped

const zero: Vec = { x: 0, y: 0 };

/** The speed a ball is thrown at, in px per ms: the pointer's last moves. */
export function releaseVelocity(samples: Sample[]): Vec {
  const last = samples.at(-1);
  if (!last) return zero;
  const first = samples.find((s) => last.t - s.t <= SAMPLE_MS) ?? last;
  const dt = last.t - first.t;
  if (dt <= 0) return zero;
  const v = { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };
  const speed = Math.hypot(v.x, v.y);
  return speed > MAX_SPEED ? { x: (v.x / speed) * MAX_SPEED, y: (v.y / speed) * MAX_SPEED } : v;
}

/** The speed a ball is let go at: the pointer's last moves up to the moment
 * it is let go, so a ball held still, then let go, is not thrown. */
export function throwVelocity(moves: Sample[], letGo: Sample): Vec {
  return releaseVelocity([...moves, letGo]);
}

/** Where the ball may be: inside the window, off its very edge. */
export function clampTo(p: Vec, box: Box): Vec {
  const maxX = Math.max(EDGE, box.w - ballSize() - EDGE), maxY = Math.max(EDGE, box.h - ballSize() - EDGE);
  return { x: Math.min(Math.max(p.x, EDGE), maxX), y: Math.min(Math.max(p.y, EDGE), maxY) };
}

/** One step of dt ms of a thrown ball (p its top left): it slows and bounces off the edges. */
export function step(p: Vec, v: Vec, dt: number, box: Box): { p: Vec; v: Vec } {
  const k = Math.exp(-dt / SLOW_MS);
  const travel = SLOW_MS * (1 - k); // the distance a slowing ball covers in dt, per unit of speed
  let x = p.x + v.x * travel, y = p.y + v.y * travel, vx = v.x * k, vy = v.y * k;
  const maxX = Math.max(EDGE, box.w - ballSize() - EDGE), maxY = Math.max(EDGE, box.h - ballSize() - EDGE);
  if (x < EDGE) { x = EDGE + (EDGE - x) * BOUNCE; vx = -vx * BOUNCE; }
  else if (x > maxX) { x = maxX - (x - maxX) * BOUNCE; vx = -vx * BOUNCE; }
  if (y < EDGE) { y = EDGE + (EDGE - y) * BOUNCE; vy = -vy * BOUNCE; }
  else if (y > maxY) { y = maxY - (y - maxY) * BOUNCE; vy = -vy * BOUNCE; }
  return { p: clampTo({ x, y }, box), v: { x: vx, y: vy } };
}

/** A ball this slow has stopped. */
export const atRest = (v: Vec): boolean => Math.hypot(v.x, v.y) < REST;

/** A ball that comes to rest over the top bar goes back home there. */
export const overTopBar = (p: Vec, barBottom: number): boolean => p.y + ballSize() / 2 < barBottom;

/** The side of the window the ball is on, for the chat to dock there. */
export const sideOf = (p: Vec, box: Box): "left" | "right" => (p.x + ballSize() / 2 < box.w / 2 ? "left" : "right");

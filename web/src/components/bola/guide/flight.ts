// How Bola flies in a tutorial, and the sparkles left behind. Pure: the
// drawing is in GuideSky.tsx.
import { ballSize } from "../bolaSize";
import type { Vec } from "../bolaThrow";

/** The ball in a tutorial, across: as large as the person's own, and never too small to follow. */
export const guideBall = () => Math.max(30, ballSize());
export const COLOURS = ["#5ec8ff", "#8b6cff", "#ff7ad9", "#ffb35c", "#ffffff"] as const;

export const distance = (a: Vec, b: Vec) => Math.hypot(b.x - a.x, b.y - a.y);

/** How long a flight takes: a short hop is quick, across the screen about a second. */
export const flightMs = (a: Vec, b: Vec) => Math.round(Math.min(1150, 380 + distance(a, b) * 0.75));

/** Slow to leave and to land. */
export const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Where the ball is, t from 0 to 1 along a curve that bows to one side, more on a longer flight. */
export function along(a: Vec, b: Vec, t: number): Vec {
  const d = distance(a, b);
  if (d === 0) return b;
  const bow = Math.min(140, d * 0.22) * (b.x >= a.x ? -1 : 1);
  const mid = { x: (a.x + b.x) / 2 - ((b.y - a.y) / d) * bow, y: (a.y + b.y) / 2 + ((b.x - a.x) / d) * bow };
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * mid.x + t * t * b.x, y: u * u * a.y + 2 * u * t * mid.y + t * t * b.y };
}

export type Sparkle = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; colour: string; star: boolean };

/** Sparkles let go at a spot; more of them in a burst (Bola presses something). */
export function sparkles(at: Vec, n: number, burst = false, random: () => number = Math.random): Sparkle[] {
  return Array.from({ length: n }, () => {
    const angle = random() * Math.PI * 2, speed = (burst ? 0.09 : 0.02) + random() * (burst ? 0.16 : 0.05);
    return {
      x: at.x + (random() - 0.5) * 12, y: at.y + (random() - 0.5) * 12, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      age: 0, life: 520 + random() * 620, size: 2 + random() * (burst ? 5 : 4),
      colour: COLOURS[Math.floor(random() * COLOURS.length)] ?? COLOURS[1], star: random() < 0.6,
    };
  });
}

/** The sparkles a moment later: drifting, falling a little, and gone when their time is up. */
export function drift(all: Sparkle[], ms: number): Sparkle[] {
  return all.flatMap((s) => (s.age + ms >= s.life ? [] : [{ ...s, age: s.age + ms, x: s.x + s.vx * ms, y: s.y + s.vy * ms, vy: s.vy + 0.00009 * ms }]));
}

type Rect = Pick<DOMRect, "left" | "top" | "right" | "bottom">;
type Size = { w: number; h: number };

/** Where the ball stands by what it shows, as a cursor does: at its lower right, never over its words, inside the window. */
export function standBy(r: Rect, win: Size): Vec {
  const half = guideBall() / 2;
  return { x: Math.min(Math.max(r.right + 4, half + 4), win.w - half - 4), y: Math.min(Math.max(r.bottom + 4, half + 4), win.h - half - 4) };
}

/**
 * Where Bola's words go (their top left): under what is shown, or above it, or beside something tall; inside the
 * window. beside: a box to type in has more of its form under it, so they stand at its side when there is room.
 */
export function wordsAt(r: Rect | null, bubble: Size, win: Size, beside = false): Vec {
  const inside = (x: number, y: number) => ({ x: Math.max(12, Math.min(x, win.w - bubble.w - 12)), y: Math.max(12, Math.min(y, win.h - bubble.h - 12)) });
  if (!r) return inside((win.w - bubble.w) / 2, (win.h - bubble.h) / 2);
  const gap = 26;
  if (beside && r.right + gap + bubble.w <= win.w - 12) return inside(r.right + gap, r.top);
  if (r.bottom + gap + bubble.h <= win.h - 12) return inside(r.left, r.bottom + gap);
  if (r.top - gap - bubble.h >= 12) return inside(r.left, r.top - gap - bubble.h);
  if (r.right + gap + bubble.w <= win.w - 12) return inside(r.right + gap, r.top);
  return inside(r.left - gap - bubble.w, r.top);
}

/** How long Bola waits before opening something, so what it says can be read. */
export const readingMs = (words: string) => Math.min(4200, Math.max(1500, words.split(/\s+/).length * 190));
/** The same for a place asked to be opened, not explained. */
export const QUICK_MS = 450;

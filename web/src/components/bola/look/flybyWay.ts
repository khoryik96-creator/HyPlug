// Once round the page, to show how Bola's ball looks and the trail it leaves
// (1.279.0). Pure: BolaFlyby.tsx flies it.
import type { Vec } from "../bolaThrow";

export const FLYBY_MS = 3600;
/** Past these places, in parts of the window. */
const PAST: readonly Vec[] = [{ x: 0.72, y: 0.62 }, { x: 0.46, y: 0.3 }, { x: 0.2, y: 0.66 }, { x: 0.5, y: 0.8 }, { x: 0.8, y: 0.4 }];

/** Where the ball is, t from 0 to 1: out from home, round in one smooth line, and home again. */
export function flybyAt(t: number, home: Vec, win: { w: number; h: number }): Vec {
  if (t <= 0 || t >= 1) return home;
  const stops = [home, home, ...PAST.map((p) => ({ x: p.x * win.w, y: p.y * win.h })), home, home];
  const at = (1 - Math.cos(Math.PI * t)) / 2 * (stops.length - 3), i = Math.min(stops.length - 4, Math.floor(at)), f = at - i;
  const [a = home, b = home, c = home, d = home] = stops.slice(i, i + 4);
  const on = (k: "x" | "y") => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f ** 2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3);
  return { x: on("x"), y: on("y") };
}

// Where Bola sits (1.213.0, 1.221.0): the chat docks bottom left or bottom
// right, as the person last chose it, and the ball, once thrown, rests where
// it landed (as a share of the window, so it stays put when the window is
// resized); both kept in this browser only (a convenience, not data).
import type { Box, Vec } from "./bolaThrow";

export type BolaSide = "left" | "right";

const KEY = "hyplug.bola.side";
const SPOT = "hyplug.bola.spot";

export function savedSide(): BolaSide {
  try { return localStorage.getItem(KEY) === "left" ? "left" : "right"; } catch { return "right"; }
}

export function saveSide(side: BolaSide): void {
  try { localStorage.setItem(KEY, side); } catch { /* private window: the side lasts this visit only */ }
}

/** Where the thrown ball rests (its top left, px), or null: home in the top bar. */
export function savedSpot(): Vec | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SPOT) ?? "null");
    if (typeof v !== "object" || v === null) return null;
    const { fx, fy } = v as { fx?: unknown; fy?: unknown };
    if (typeof fx !== "number" || typeof fy !== "number" || !Number.isFinite(fx) || !Number.isFinite(fy)) return null;
    return { x: fx * window.innerWidth, y: fy * window.innerHeight };
  } catch { return null; }
}

export function saveSpot(p: Vec, box: Box): void {
  try { localStorage.setItem(SPOT, JSON.stringify({ fx: p.x / box.w, fy: p.y / box.h })); } catch { /* private window: this visit only */ }
}

export function clearSpot(): void {
  try { localStorage.removeItem(SPOT); } catch { /* nothing kept */ }
}

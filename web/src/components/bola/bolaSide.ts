// Where Bola's chat docks (1.213.0): bottom left or bottom right, as the
// person last chose it, kept in this browser only (a convenience, not data).
export type BolaSide = "left" | "right";

const KEY = "hyplug.bola.side";

export function savedSide(): BolaSide {
  try { return localStorage.getItem(KEY) === "left" ? "left" : "right"; } catch { return "right"; }
}

export function saveSide(side: BolaSide): void {
  try { localStorage.setItem(KEY, side); } catch { /* private window: the side lasts this visit only */ }
}

// The way Bola's ball went, and what it sheds, as the graphics chip takes
// them (1.279.0). Pure: trailSky.ts draws it.
import type { Vec } from "../bolaThrow";
import type { DrawnLook } from "./looks";

/** A place the ball was: when (ms), how far it had come (px), and whether it bounced there. */
export type Spot = Vec & { t: number; s: number; corner?: boolean };
/** Something shed on the way. */
export type Bit = Vec & { vx: number; vy: number; t: number; life: number; r: number; seed: number };

/** How long each trail stays, ms. */
export const LIFE: Record<DrawnLook, number> = { silk: 820, lights: 1250, liquid: 1050, pearl: 620 };
const STEP = 4; // px between two points of the line drawn

/** A smooth line through the places the ball was; a bounce stays a corner. */
export function curve(way: readonly Spot[]): Spot[] {
  const out: Spot[] = [];
  way.forEach((p1, i) => {
    const p2 = way[i + 1];
    if (!p2) { out.push(p1); return; }
    const p0 = (p1.corner ? undefined : way[i - 1]) ?? p1, p3 = (p2.corner ? undefined : way[i + 2]) ?? p2;
    const n = Math.max(1, Math.min(40, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / STEP)));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      const at = (k: "x" | "y") => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t ** 2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t ** 3);
      out.push({ x: at("x"), y: at("y"), t: p1.t + (p2.t - p1.t) * t, s: p1.s + (p2.s - p1.s) * t });
    }
  });
  return out;
}

/** How sharply the line turns at each point: 1 / radius, to the right on the screen when positive; felt a little before and after. */
export function bends(line: readonly Spot[]): number[] {
  const k = 4, reach = 5;
  const raw = line.map((p, i) => {
    const a = line[i - k], b = line[i + k];
    if (!a || !b) return 0;
    const d = Math.atan2(b.y - p.y, b.x - p.x) - Math.atan2(p.y - a.y, p.x - a.x);
    return (2 * (d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d)) / Math.max(1, b.s - a.s);
  });
  return raw.map((_, i) => {
    let most = 0;
    for (let j = -reach; j <= reach; j++) { const near = (raw[i + j] ?? 0) * (1 - Math.abs(j) / 8); if (Math.abs(near) > Math.abs(most)) most = near; }
    return most;
  });
}

const WIDE: Record<DrawnLook, number> = { silk: 1.3, lights: 0, liquid: 1.3, pearl: 1 }; // of the ball's radius, to each side
const HANGS = { x: 0.3, y: -0.954 }; // the northern lights hang one way, whichever way the ball goes

/** The strip of light along the way: x, y, u, v, age and strength of each corner of its triangles. */
export function strip(look: DrawnLook, way: readonly Spot[], now: number, r: number): number[] {
  const line = curve(way), bend = bends(line), out: number[] = [], k = 3;
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - k)] ?? p, b = line[Math.min(line.length - 1, i + k)] ?? p;
    const age = Math.min(1, (now - p.t) / LIFE[look]), u = p.s / r, end = Math.min(1, i / 8); // the oldest end never stops dead
    if (look === "lights") {
      const h = r * 3.6, y = p.y + r * 0.5;
      out.push(p.x - HANGS.x * h * 0.08, y - HANGS.y * h * 0.08, u, -0.08, age, end, p.x + HANGS.x * h, y + HANGS.y * h, u, 1, age, end);
      return;
    }
    const dx = b.x - a.x, dy = b.y - a.y, far = Math.hypot(dx, dy) || 1, tx = dx / far, ty = dy / far;
    const w = r * WIDE[look] * (0.25 + 0.75 * Math.min(1, far / Math.max(1, b.s - a.s)));
    // Inside a sharp bend the strip ends at the bend's middle, so it never folds over itself.
    const turn = bend[i] ?? 0, room = Math.abs(turn) > 1e-5 ? 0.85 / Math.abs(turn) : Infinity;
    const left = turn > 0 ? w : Math.min(w, room), right = turn > 0 ? Math.min(w, room) : w;
    out.push(p.x + ty * left, p.y - tx * left, u, left / w, age, end, p.x - ty * right, p.y + tx * right, u, -right / w, age, end);
  });
  return out;
}

const AROUND = 72; // steps round a ring
/** The mark a press leaves: the same light, as a ring that opens (age 0 to 1). */
export function ring(look: DrawnLook, { x, y }: Vec, age: number, r: number): number[] {
  const out: number[] = [], lights = look === "lights";
  const at = r * (0.7 + 2.5 * (1 - (1 - age) ** 2.4)), w = r * (lights ? 1.7 : 0.85), a = 0.16 + 0.84 * age;
  for (let i = 0; i <= AROUND; i++) {
    const th = (i / AROUND) * 2 * Math.PI, u = (Math.abs(i - AROUND / 2) / (AROUND / 2)) * 11 + 3, c = Math.cos(th), s = Math.sin(th);
    const near = at - w * (lights ? 0.08 : 1), far = at + w;
    out.push(x + c * near, y + s * near, u, lights ? -0.08 : -1, a, 1, x + c * far, y + s * far, u, 1, a, 1);
  }
  return out;
}

/** What each look sheds: how often (in radii), how long it lasts, how large, how it moves. */
type Shed = { gap: number; life: [number, number]; size: [number, number]; out: number; up?: number; lift: number; fall?: number; spread: number; carry: number; shrink?: true; wobble?: number; pop?: true };
export const SHED: Record<DrawnLook, Shed> = {
  silk: { gap: 2.2, life: [500, 500], size: [0.1, 0.16], out: 0.9, lift: -0.004, spread: 0.02, carry: 0.1 }, // motes of light
  lights: { gap: 1, life: [700, 900], size: [0.16, 0.34], out: 0.7, up: 3, lift: -0.006, spread: 0.006, carry: 0.02 }, // stars
  liquid: { gap: 0.9, life: [420, 520], size: [0.1, 0.3], out: 1, lift: 0, fall: 0.00016, spread: 0.05, carry: 0.16, shrink: true }, // drops
  pearl: { gap: 0.75, life: [900, 1100], size: [0.16, 0.52], out: 0.7, lift: -0.024, spread: 0.02, carry: 0.06, wobble: 0.3, pop: true }, // bubbles
};

/** One thing shed at a place, by a ball moving at v (px per ms). */
export function shed(look: DrawnLook, at: Vec, v: Vec, r: number, t: number, random: () => number = Math.random): Bit {
  const k = SHED[look], side = (random() * 2 - 1) * k.out * r, speed = Math.hypot(v.x, v.y) || 1, z = random();
  return {
    x: at.x - (v.y / speed) * side, y: at.y + (v.x / speed) * side - random() * (k.up ?? 0) * r,
    vx: v.x * k.carry + (random() * 2 - 1) * k.spread, vy: v.y * k.carry + (random() * 2 - 1) * k.spread + k.lift * (0.5 + random()),
    t, life: k.life[0] + random() * k.life[1], r: r * (k.size[0] + k.size[1] * z * z), seed: random(),
  };
}

/** Things flung out all round from a place, off the edge of a ball of radius from. */
export function burst(look: DrawnLook, at: Vec, n: number, r: number, t: number, from = 0, random: () => number = Math.random): Bit[] {
  return Array.from({ length: n }, () => {
    const th = random() * 2 * Math.PI, speed = 0.2 + random() * 0.36, out = { x: Math.cos(th), y: Math.sin(th) };
    return { ...shed(look, { x: at.x + out.x * from, y: at.y + out.y * from }, { x: 0, y: 0 }, r, t, random), vx: out.x * speed, vy: out.y * speed };
  });
}

/** Where something shed is now, and how large: x, y, r, its number and its age; null once it is gone. */
export function bitNow(look: DrawnLook, b: Bit, now: number): [number, number, number, number, number] | null {
  const k = SHED[look], dt = now - b.t, age = dt / b.life;
  if (age < 0 || age >= 1) return null;
  const slowing = 260 * (1 - Math.exp(-dt / 260)), sway = k.wobble ? Math.sin(dt * 0.005 + b.seed * 9) * b.r * k.wobble : 0;
  const size = Math.min(1, dt / 90) * (k.shrink ? 1 - age * age : 1) * (k.pop && age > 0.8 ? 1 + (age - 0.8) * 1.6 : 1);
  return [b.x + b.vx * slowing + sway, b.y + (b.vy - k.lift) * slowing + k.lift * dt + (k.fall ?? 0) * dt * dt, b.r * size, b.seed, age];
}

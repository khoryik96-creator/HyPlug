// The disco ball itself (1.268.0): a ball of small mirrors in Bola's own
// colours, and the spots of light it throws over the page. The sums are
// pure; paintBall and paintLights draw them.
import type { Vec } from "../bolaThrow";
import type { Pose } from "./moves";

/** Bola's colours, as its orb has them, around the ball. */
const AROUND = [[94, 200, 255], [139, 108, 255], [255, 122, 217], [255, 179, 92]] as const;
export type Colour = readonly [number, number, number];

/** The colour part of the way round (any number: it goes on round). */
export function colourAt(part: number): Colour {
  const p = ((part % 1) + 1) % 1 * AROUND.length, i = Math.floor(p), f = p - i;
  const a = AROUND[i % AROUND.length] ?? AROUND[0], b = AROUND[(i + 1) % AROUND.length] ?? AROUND[0];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** The same numbers each time, so no mirror flickers: 0 to 1. */
const chance = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/** One mirror: from and to in height (latitude) and round (longitude), in radians; odd: how it sits, a little unlike the next. */
export type Mirror = { low: number; high: number; from: number; to: number; odd: number };

const ROWS = 15, GAP = 0.07;
/** The mirrors, in rows; fewer in a row towards the top and the bottom, so all are about as wide. */
export const MIRRORS: readonly Mirror[] = Array.from({ length: ROWS }, (_, row) => {
  const tall = Math.PI / ROWS, low = -Math.PI / 2 + row * tall, high = low + tall;
  const n = Math.max(5, Math.round((2 * Math.PI * Math.cos((low + high) / 2)) / tall)), wide = (2 * Math.PI) / n;
  return Array.from({ length: n }, (__, i): Mirror => ({
    low: low + tall * GAP, high: high - tall * GAP, from: i * wide + wide * GAP, to: (i + 1) * wide - wide * GAP, odd: chance(row * 53 + i),
  }));
}).flat();

type Point = readonly [x: number, y: number, z: number];
const TILT = 0.3; // seen a little from below, as one hangs
/** A place on the ball, turned: x right, y down, z towards the person; all within 1. */
export function onBall(lat: number, lon: number, turn: number): Point {
  const x = Math.cos(lat) * Math.sin(lon + turn), y = -Math.sin(lat), z = Math.cos(lat) * Math.cos(lon + turn);
  return [x, y * Math.cos(TILT) - z * Math.sin(TILT), y * Math.sin(TILT) + z * Math.cos(TILT)];
}

const LAMP: Point = [-0.46, -0.62, 0.636]; // up and to the left
/** How a mirror looks now: null behind the ball; shine: how much of the lamp it throws back, 0 to 1. */
export function lookOf(m: Mirror, turn: number): { corners: Point[]; shine: number; light: number } | null {
  const mid = onBall((m.low + m.high) / 2, (m.from + m.to) / 2, turn);
  if (mid[2] <= 0.02) return null;
  const facing = mid[0] * LAMP[0] + mid[1] * LAMP[1] + mid[2] * LAMP[2];
  // Each sits a little askew, so they catch the lamp one after another as the ball turns: smoothly, never as a flash.
  const caught = Math.max(0, Math.cos((m.odd - 0.5) * 2.4 + turn * 2 + m.from * 3));
  return {
    corners: [onBall(m.low, m.from, turn), onBall(m.low, m.to, turn), onBall(m.high, m.to, turn), onBall(m.high, m.from, turn)],
    light: Math.max(0, facing), shine: Math.max(0, facing) ** 3 * (0.35 + 0.65 * caught ** 4) + 0.35 * caught ** 10 * mid[2],
  };
}

const css = ([r, g, b]: Colour, alpha = 1) => `rgba(${String(Math.round(r))},${String(Math.round(g))},${String(Math.round(b))},${alpha.toFixed(3)})`;
const mix = (a: Colour, b: Colour, f: number): Colour => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
const DARK: Colour = [38, 20, 84], WHITE: Colour = [255, 255, 255];

/** Draws the ball around 0,0, r across from its middle. */
export function paintBall(pen: CanvasRenderingContext2D, r: number, turn: number) {
  pen.fillStyle = css(DARK);
  pen.beginPath(); pen.arc(0, 0, r, 0, Math.PI * 2); pen.fill();
  const glints: { at: Point; much: number }[] = [];
  for (const m of MIRRORS) {
    const look = lookOf(m, turn);
    if (!look) continue;
    const [first, ...rest] = look.corners;
    if (!first) continue;
    // The room is mirrored in it: Bola's colours, by where on the ball it is now and how it sits.
    const seen = colourAt((first[0] + first[1]) * 0.28 + m.odd * 0.22 + turn * 0.05);
    pen.fillStyle = css(mix(mix(DARK, seen, 0.42 + 0.5 * look.light + 0.16 * m.odd), WHITE, Math.min(0.94, look.shine)));
    pen.beginPath(); pen.moveTo(first[0] * r, first[1] * r);
    for (const p of rest) pen.lineTo(p[0] * r, p[1] * r);
    pen.closePath(); pen.fill();
    if (look.shine > 0.78) glints.push({ at: first, much: (look.shine - 0.78) / 0.22 });
  }
  // Rounder: darker at the edge, away from the lamp.
  const round = pen.createRadialGradient(-r * 0.35, -r * 0.45, r * 0.2, 0, 0, r * 1.02);
  round.addColorStop(0, "rgba(255,255,255,0.16)"); round.addColorStop(0.55, "rgba(30,10,80,0)"); round.addColorStop(1, "rgba(24,6,66,0.62)");
  pen.fillStyle = round; pen.beginPath(); pen.arc(0, 0, r, 0, Math.PI * 2); pen.fill();
  pen.fillStyle = "#fff";
  for (const { at, much } of glints) glint(pen, at[0] * r, at[1] * r, r * 0.2 * Math.min(1, much));
}

/** A four-pointed twinkle. */
function glint(pen: CanvasRenderingContext2D, x: number, y: number, r: number) {
  pen.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, d = i % 2 === 0 ? r : r * 0.14;
    pen.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  pen.closePath(); pen.fill();
}

export type Spot = Vec & { size: number; colour: Colour; bright: number };
const RAYS = Array.from({ length: 96 }, (_, i) => ({ lat: (chance(i + 700) - 0.5) * 2.3, lon: (i * 2.399963) % (Math.PI * 2), colour: chance(i + 90), size: 0.7 + chance(i + 31) * 0.8 }));

/** The spots of light on the page: each mirror's ray meets the page behind the ball, so they sweep across as it turns, larger further off. */
export function spotsAt(from: Vec, win: { w: number; h: number }, turn: number): Spot[] {
  const away = Math.max(win.w, win.h) * 0.36, out: Spot[] = [];
  for (const ray of RAYS) {
    const [x, y, z] = onBall(ray.lat, ray.lon, -turn * 0.6);
    if (z < 0.16) continue; // not towards the page
    const at = { x: from.x + (x / z) * away, y: from.y + (y / z) * away }, size = 13 * ray.size * Math.min(3.2, 1 / z);
    if (at.x < -size || at.x > win.w + size || at.y < -size || at.y > win.h + size) continue;
    out.push({ ...at, size, colour: mix(colourAt(ray.colour), WHITE, 0.28), bright: Math.min(1, (z - 0.16) * 2.6) });
  }
  return out;
}

const BEAMS = 7;
/** Draws the beams, the spots and the string it hangs from, over the whole page. */
export function paintLights(pen: CanvasRenderingContext2D, pose: Pose, r: number, win: { w: number; h: number }) {
  pen.clearRect(0, 0, win.w, win.h);
  if (pose.lights <= 0) return;
  const far = Math.hypot(win.w, win.h) * 0.62;
  for (let i = 0; i < BEAMS; i++) {
    const a = (i / BEAMS) * Math.PI * 2 + pose.turn * 0.22 + Math.sin(pose.turn * 0.5 + i * 1.7) * 0.22, wide = 0.07 + 0.03 * Math.sin(pose.turn * 0.7 + i);
    const c = colourAt(i / BEAMS + 0.1), beam = pen.createRadialGradient(pose.x, pose.y, r * 0.9, pose.x, pose.y, far);
    beam.addColorStop(0, css(c, 0.34 * pose.lights)); beam.addColorStop(1, css(c, 0));
    pen.fillStyle = beam; pen.beginPath(); pen.moveTo(pose.x, pose.y);
    pen.lineTo(pose.x + Math.cos(a - wide) * far, pose.y + Math.sin(a - wide) * far); pen.lineTo(pose.x + Math.cos(a + wide) * far, pose.y + Math.sin(a + wide) * far);
    pen.closePath(); pen.fill();
  }
  for (const s of spotsAt(pose, win, pose.turn)) {
    const soft = pen.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.size), alpha = 0.72 * s.bright * pose.lights;
    soft.addColorStop(0, css(s.colour, alpha)); soft.addColorStop(0.6, css(s.colour, alpha * 0.7)); soft.addColorStop(1, css(s.colour, 0));
    pen.fillStyle = soft; pen.beginPath(); pen.arc(s.x, s.y, s.size, 0, Math.PI * 2); pen.fill();
  }
  // The string, from the top of the page to its cap; it leans with the ball.
  const top = { x: pose.x + Math.sin(pose.lean) * r, y: pose.y - Math.cos(pose.lean) * r };
  pen.strokeStyle = `rgba(235,230,255,${(0.75 * pose.mirrors).toFixed(3)})`; pen.lineWidth = 1.5;
  pen.beginPath(); pen.moveTo(win.w / 2, 0); pen.lineTo(top.x, top.y * pose.mirrors); pen.stroke();
}

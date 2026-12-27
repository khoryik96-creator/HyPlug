// Where Bola is at each moment of its dance (1.268.0): out of its place, a
// disco ball in the middle of the page, and home again. Pure: BolaDance.tsx
// draws it.
import type { Vec } from "../bolaThrow";
import { along, ease } from "../guide/flight";

export const FLY = 1000; // ms: to the middle, growing
export const DANCE = 10_000; // ms: there
export const HOME = 900; // ms: back
export const BEAT = 500; // ms: 120 beats a minute, though nothing is heard
const TURNS_TO_MIRRORS = 700; // ms: from the orb it is into mirrors

type Size = { w: number; h: number };
/** The disco ball's radius: a big one, but never most of a phone. */
export const radiusIn = (win: Size) => Math.round(Math.min(120, Math.max(64, Math.min(win.w, win.h) * 0.15)));
/** Where it dances: the middle, a little up, so there is room under it. */
export const middleOf = (win: Size): Vec => ({ x: win.w / 2, y: win.h * 0.43 });

export type Pose = Vec & {
  /** Its size: 0 as in its place, 1 the whole disco ball. */ grown: number;
  /** 0 the orb, 1 all mirrors. */ mirrors: number;
  /** How bright the lights are. */ lights: number;
  /** Turned so far, and leaning, in radians. */ turn: number; lean: number;
};

const upTo1 = (n: number) => Math.min(1, Math.max(0, n));

/** Turned so far after ms of dancing: always on, faster and slower by turns. */
export const turnAt = (ms: number) => ms / 1000 * 1.25 + Math.sin(ms / 1500) * 0.8;

/** In the middle: it swings from side to side over two beats and hops on each; every fourth bar the hops are higher. */
function dancing(ms: number, win: Size): Pose {
  const at = middleOf(win), r = radiusIn(win), warm = upTo1(ms / 800);
  const swing = Math.sin((Math.PI * ms) / (BEAT * 2)), hop = Math.abs(Math.sin((Math.PI * ms) / BEAT)) * (Math.floor(ms / (BEAT * 4)) % 4 === 3 ? 0.55 : 0.28);
  const mirrors = upTo1(ms / TURNS_TO_MIRRORS);
  return { x: at.x + swing * r * 0.55 * warm, y: at.y - hop * r * warm, grown: 1, mirrors, lights: mirrors, turn: turnAt(ms), lean: swing * 0.16 * warm };
}

/** The pose at ms since it set out; leftAt: when it was stopped (or its time was up). null: it is home. */
export function poseAt(ms: number, leftAt: number | null, home: Vec, win: Size): Pose | null {
  if (leftAt === null) {
    if (ms >= FLY) return dancing(ms - FLY, win);
    const t = ease(ms / FLY);
    return { ...along(home, middleOf(win), t), grown: t, mirrors: 0, lights: 0, turn: 0, lean: 0 };
  }
  const t = upTo1((ms - leftAt) / HOME);
  if (t >= 1) return null;
  const from = poseAt(leftAt, null, home, win), e = ease(t);
  if (!from) return null;
  return { ...along(from, home, e), grown: from.grown * (1 - e), mirrors: from.mirrors * upTo1(1 - t * 1.6), lights: from.lights * upTo1(1 - t * 2), turn: from.turn + e * 1.5, lean: from.lean * (1 - e) };
}

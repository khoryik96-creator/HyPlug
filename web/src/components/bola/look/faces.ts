// The clock of Bola's balls: one for all of them. It draws only those that
// can be seen, the small ones half as often, and slows down by itself on a
// computer that is busy. With reduced motion asked for, each is one still
// picture.
import { calm } from "../guide/overPage";
import { cannotDraw, type DrawnLook } from "./looks";
import { paintBall } from "./painter";

const SMALL = 60; // px: a ball below this is drawn about 30 times a second, which looks the same
const EVERY = { small: 30, large: 12 }; // ms between two pictures at least, so a 120 Hz screen costs no more
const SHARE = 25; // times as long between two pictures as one takes to make: at most a 25th of the page's time, whatever the computer
const BUSY = 3.4; // times as fast while Bola thinks
const EASE = 260; // ms: into and out of that
const STILL_AT = 7.8; // seconds: the moment a still ball shows, its light near its height
const ROUND = 7200; // seconds: its clock starts over, as the graphics chip counts large numbers coarsely

type Face = {
  canvas: HTMLCanvasElement; look: DrawnLook; onShown: () => void;
  px: number; seen: boolean; shown: boolean; busy: boolean; still: boolean; due: number; time: number; speed: number; voice: number;
};
const faces = new Set<Face>();
let frame = 0, last = 0, count = 0, usual = 16, pace = 1, cost = 0;

/** How many times as seldom to draw: more so while the page is slow (ms: a frame, on average), and back again. */
export const nextPace = (now: number, ms: number) => (ms > 34 ? Math.min(6, now + 1) : ms < 22 ? Math.max(1, now - 1) : now);

function draw(face: Face): boolean {
  try {
    if (!paintBall(face.canvas, face.look, { time: face.time, voice: face.voice, px: face.px })) return false;
  } catch { cannotDraw(); return false; } // every ball is the classic one here
  if (!face.shown) { face.shown = true; face.onShown(); }
  return true;
}

function tick(now: number) {
  const dt = Math.min(Math.max(now - last, 0), 100), still = calm();
  last = now; count++;
  usual = usual * 0.95 + dt * 0.05;
  if (count % 60 === 0) pace = nextPace(pace, usual);
  let more = false;
  for (const face of faces) {
    if (!face.seen || face.px === 0) continue;
    if (still || face.still) {
      if (!face.shown) { face.time = STILL_AT; face.voice = 0; if (!draw(face)) more = true; } // until it could be drawn, once
      continue;
    }
    more = true;
    const k = Math.min(1, dt / EASE);
    face.speed += ((face.busy ? BUSY : 1) - face.speed) * k; face.voice += ((face.busy ? 0.3 : 0) - face.voice) * k;
    face.time = (face.time + (dt / 1000) * face.speed) % ROUND;
    if (face.shown && now < face.due) continue;
    const began = performance.now();
    draw(face);
    cost = cost * 0.9 + (performance.now() - began) * 0.1;
    face.due = now + Math.max((face.px < SMALL ? EVERY.small : EVERY.large) * pace, cost * SHARE);
  }
  frame = more ? requestAnimationFrame(tick) : 0; // rests with nothing to draw
}
const wake = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); } };

const of = (canvas: Element) => [...faces].find((f) => f.canvas === canvas);
let sizes: ResizeObserver | undefined, sights: IntersectionObserver | undefined;
function watch(canvas: HTMLCanvasElement) {
  sizes ??= new ResizeObserver((all) => {
    for (const { target, contentRect } of all) {
      const face = of(target);
      if (!face) continue;
      face.px = contentRect.width;
      // Two dots for each on a plain screen: the ball grows when it is pointed at or a record is held over it.
      const side = Math.round(face.px * Math.min(3, Math.max(2, window.devicePixelRatio || 1)));
      if (face.canvas.width !== side) { face.canvas.width = side; face.canvas.height = side; if (side > 0) draw(face); }
      wake();
    }
  });
  sights ??= new IntersectionObserver((all) => {
    for (const { target, isIntersecting } of all) { const face = of(target); if (face) face.seen = isIntersecting; }
    wake();
  }, { rootMargin: "40px" });
  sizes.observe(canvas); sights.observe(canvas);
}

/** Draws a ball in a canvas until stopped (still: one picture of it); onShown: its first picture is there. */
export function showFace(canvas: HTMLCanvasElement, look: DrawnLook, still: boolean, onShown: () => void) {
  // They all start at the same moment of the clock, so balls of one look look alike.
  const face: Face = { canvas, look, onShown, px: 0, seen: false, shown: false, busy: false, still, due: 0, time: still ? STILL_AT : (performance.now() / 1000) % ROUND, speed: 1, voice: 0 };
  faces.add(face);
  watch(canvas);
  wake();
  return {
    busy: (on: boolean) => { face.busy = on; },
    stop: () => { faces.delete(face); sizes?.unobserve(canvas); sights?.unobserve(canvas); },
  };
}

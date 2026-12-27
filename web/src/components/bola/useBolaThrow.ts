import { useCallback, useEffect, useRef, useState } from "react";

import { ballSize, onSize } from "./bolaSize";
import { type Box, DRAG_FROM, EDGE, type Sample, type Vec, atRest, clampTo, overTopBar, step, throwVelocity } from "./bolaThrow";
import { BOLA_OWN, clearOf, pageRects } from "./bolaClear";
import { clearSpot, saveSpot, savedSpot } from "./bolaSide";

const win = (): Box => ({ w: window.innerWidth, h: window.innerHeight });
const barBottom = () => document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 56;
const calm = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const JUST_DRAGGED_MS = 500; // a double-click this soon after a drag is part of the drag
const STEP_MS = 8;
const LOOK_AGAIN_MS = 200; // the page changed: where the ball may rest is looked at again this soon after
/** Where the ball is shown for the spot it was let go at: there, or the nearest spot clear of the page's controls and words. */
const clearSpotFor = (p: Vec) => clearOf(p, pageRects(win()), win(), barBottom() + EDGE);

/**
 * Dragging and throwing Bola's ball (1.221.0). `at` is where the ball floats
 * (its top left in the window) or null when it sits home in the top bar.
 * `press` starts on a pointerdown on the ball: past a few px it is a drag;
 * let go, it flies on, slows, bounces off the edges and rests there (kept in
 * this browser), or home again when it rests over the top bar. Resting, it
 * steps aside from the page's controls and words (1.240.0, bolaClear.ts),
 * and back when the page changes and its spot is clear again. `dragged`
 * tells a double-click that was really a drag, and `moving` whether it is
 * being dragged or is flying now. A press on a flying ball catches it. `onWay`
 * is told of each place its middle is on the way, for its trail (1.279.0):
 * where it sets out, where it bounces, and when (performance.now()).
 */
export function useBolaThrow(onLand: (at: Vec | null) => void, onWay: (middle: Vec, how: "start" | "bounce" | undefined, when: number) => void = () => undefined) {
  const [at, setAt] = useState<Vec | null>(() => { const s = savedSpot(); return s && clampTo(s, win()); });
  const pos = useRef(at);
  const chosen = useRef(at); // where it was let go (kept); `at` may be beside it, clear of the page
  const dragging = useRef(false);
  const dragEnd = useRef(-1e9);
  const frame = useRef(0);
  const land = useRef(onLand);
  const way = useRef(onWay);
  useEffect(() => { land.current = onLand; way.current = onWay; }, [onLand, onWay]);
  const [moving, setMoving] = useState(false);
  const put = (p: Vec | null) => { pos.current = p; setAt(p); };

  const pass = (p: Vec, how: "start" | "bounce" | undefined, when: number) => { way.current({ x: p.x + ballSize() / 2, y: p.y + ballSize() / 2 }, how, when); };

  const settle = useCallback((p: Vec) => {
    setMoving(false);
    if (overTopBar(p, barBottom())) { chosen.current = null; put(null); clearSpot(); land.current(null); return; }
    saveSpot(p, win());
    chosen.current = p;
    put(clearSpotFor(p));
    land.current(p);
  }, []);

  const fly = useCallback((from: Vec, v0: Vec) => {
    let p = from, v = v0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(Math.max(now - last, 0), 50); // a tab left and come back to does not jump
      last = now;
      // In short steps, so its trail turns where the ball bounced.
      for (let left = dt; left > 0; left -= STEP_MS) {
        const before = v;
        ({ p, v } = step(p, v, Math.min(STEP_MS, left), win()));
        pass(p, before.x * v.x < 0 || before.y * v.y < 0 ? "bounce" : undefined, now - Math.max(0, left - STEP_MS));
      }
      put(p);
      if (atRest(v)) { frame.current = 0; settle(p); return; }
      frame.current = requestAnimationFrame(tick);
    };
    if (atRest(v)) { settle(from); return; }
    frame.current = requestAnimationFrame(tick);
  }, [settle]);

  const press = useCallback((e: { clientX: number; clientY: number; button: number; pointerType: string; timeStamp: number }, ball: HTMLElement) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const caught = frame.current !== 0;
    if (caught) { cancelAnimationFrame(frame.current); frame.current = 0; } // caught in flight
    const r = ball.getBoundingClientRect();
    const grab = { x: e.clientX - r.left, y: e.clientY - r.top };
    const start = { x: e.clientX, y: e.clientY };
    let samples: Sample[] = [];
    const move = (m: PointerEvent) => {
      if (!dragging.current && Math.hypot(m.clientX - start.x, m.clientY - start.y) < DRAG_FROM) return;
      if (!dragging.current) { setMoving(true); pass({ x: r.left, y: r.top }, "start", performance.now()); }
      dragging.current = true;
      const p = clampTo({ x: m.clientX - grab.x, y: m.clientY - grab.y }, win());
      put(p); pass(p, undefined, performance.now());
      samples = [...samples.slice(-7), { x: m.clientX, y: m.clientY, t: m.timeStamp }];
    };
    const done = (u: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
      if (!dragging.current) {
        if (caught && pos.current) settle(pos.current); // caught and let go where it was
        return;
      }
      dragging.current = false;
      dragEnd.current = u.timeStamp;
      const p = pos.current ?? clampTo({ x: r.left, y: r.top }, win());
      const letGo = { x: u.clientX, y: u.clientY, t: u.timeStamp };
      fly(p, u.type === "pointercancel" || calm() ? { x: 0, y: 0 } : throwVelocity(samples, letGo));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", done);
    window.addEventListener("pointercancel", done);
  }, [fly, settle]);

  // Kept in the window when it is made smaller (or the ball larger), and clear of the page as it changes under it
  // (another page, more loaded, a scroll); no flight left running when Bola goes.
  useEffect(() => {
    const fit = () => {
      const p = chosen.current;
      if (!p || frame.current || dragging.current) return;
      chosen.current = clampTo(p, win());
      const q = clearSpotFor(chosen.current);
      if (!pos.current || q.x !== pos.current.x || q.y !== pos.current.y) put(q);
    };
    let soon = 0;
    const later = () => { if (chosen.current) { clearTimeout(soon); soon = window.setTimeout(fit, LOOK_AGAIN_MS); } };
    // Parts of the page added or taken away (not a ticking timer's words), outside Bola's own ball, chat and bubble.
    const changes = typeof MutationObserver === "undefined" ? null : new MutationObserver((records) => {
      if (records.some((r) => !(r.target instanceof Element && r.target.closest(BOLA_OWN)))) later();
    });
    changes?.observe(document.body, { childList: true, subtree: true });
    const sizes = onSize(fit);
    window.addEventListener("resize", fit);
    window.addEventListener("hashchange", later);
    window.addEventListener("scroll", later, { capture: true, passive: true });
    fit(); // a spot kept from before: clear of this page
    return () => {
      changes?.disconnect(); sizes(); clearTimeout(soon); cancelAnimationFrame(frame.current);
      window.removeEventListener("resize", fit); window.removeEventListener("hashchange", later);
      window.removeEventListener("scroll", later, { capture: true });
    };
  }, []);

  const dragged = useCallback((now: number) => dragging.current || now - dragEnd.current < JUST_DRAGGED_MS, []);
  return { at, press, dragged, moving };
}

import { useCallback, useEffect, useRef, useState } from "react";

import { type Box, DRAG_FROM, type Sample, type Vec, atRest, clampTo, overTopBar, step, throwVelocity } from "./bolaThrow";
import { clearSpot, saveSpot, savedSpot } from "./bolaSide";

const win = (): Box => ({ w: window.innerWidth, h: window.innerHeight });
const barBottom = () => document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 56;
const calm = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const JUST_DRAGGED_MS = 500; // a double-click this soon after a drag is part of the drag

/**
 * Dragging and throwing Bola's ball (1.221.0). `at` is where the ball floats
 * (its top left in the window) or null when it sits home in the top bar.
 * `press` starts on a pointerdown on the ball: past a few px it is a drag;
 * let go, it flies on, slows, bounces off the edges and rests there (kept in
 * this browser), or home again when it rests over the top bar. `dragged`
 * tells a double-click that was really a drag, and `moving` whether it is
 * being dragged or is flying now. A press on a flying ball catches it.
 */
export function useBolaThrow(onLand: (at: Vec | null) => void) {
  const [at, setAt] = useState<Vec | null>(() => { const s = savedSpot(); return s && clampTo(s, win()); });
  const pos = useRef(at);
  const dragging = useRef(false);
  const dragEnd = useRef(-1e9);
  const frame = useRef(0);
  const land = useRef(onLand);
  useEffect(() => { land.current = onLand; }, [onLand]);
  const [moving, setMoving] = useState(false);
  const put = (p: Vec | null) => { pos.current = p; setAt(p); };

  const settle = useCallback((p: Vec) => {
    setMoving(false);
    if (overTopBar(p, barBottom())) { put(null); clearSpot(); land.current(null); return; }
    saveSpot(p, win());
    land.current(p);
  }, []);

  const fly = useCallback((from: Vec, v0: Vec) => {
    let p = from, v = v0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(Math.max(now - last, 0), 50); // a tab left and come back to does not jump
      last = now;
      ({ p, v } = step(p, v, dt, win()));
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
      if (!dragging.current) setMoving(true);
      dragging.current = true;
      put(clampTo({ x: m.clientX - grab.x, y: m.clientY - grab.y }, win()));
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

  // Kept in the window when it is made smaller; no flight left running when Bola goes.
  useEffect(() => {
    const fit = () => { if (pos.current && !frame.current && !dragging.current) put(clampTo(pos.current, win())); };
    window.addEventListener("resize", fit);
    return () => { window.removeEventListener("resize", fit); cancelAnimationFrame(frame.current); };
  }, []);

  const dragged = useCallback((now: number) => dragging.current || now - dragEnd.current < JUST_DRAGGED_MS, []);
  return { at, press, dragged, moving };
}

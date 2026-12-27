import { type RefObject, useEffect, useImperativeHandle, useRef } from "react";

import type { Vec } from "../bolaThrow";
import { drift, type Sparkle, sparkles } from "./flight";

/** Lets sparkles go at a spot: a few as the ball flies, a burst when it opens something. */
export type Sky = { sparkle: (at: Vec, n: number, burst?: boolean) => void };

const MOST = 260; // sparkles at once: a long flight on a slow computer stays smooth

/** The sparkles Bola leaves behind, drawn over the page; nothing in it can be pressed. */
export function GuideSky({ skyRef }: { skyRef: RefObject<Sky | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const all = useRef<Sparkle[]>([]);
  const wake = useRef<() => void>(() => undefined);
  useImperativeHandle(skyRef, () => ({
    sparkle: (at, n, burst) => { all.current = [...all.current, ...sparkles(at, n, burst)].slice(-MOST); wake.current(); },
  }), []);
  useEffect(() => {
    const el = canvas.current;
    const pen = typeof CanvasRenderingContext2D === "undefined" ? null : el?.getContext("2d");
    if (!el || !pen) return;
    let frame = 0, last = 0;
    const fit = () => {
      const dots = Math.min(window.devicePixelRatio || 1, 2);
      el.width = window.innerWidth * dots; el.height = window.innerHeight * dots;
      pen.setTransform(dots, 0, 0, dots, 0, 0);
    };
    const draw = (now: number) => {
      all.current = drift(all.current, Math.min(now - last, 50));
      last = now;
      pen.clearRect(0, 0, window.innerWidth, window.innerHeight);
      for (const s of all.current) {
        const left = 1 - s.age / s.life;
        pen.globalAlpha = Math.min(1, left * 1.6);
        pen.fillStyle = s.colour; pen.shadowColor = s.colour; pen.shadowBlur = 8;
        pen.beginPath();
        if (s.star) star(pen, s.x, s.y, s.size * (0.6 + left)); else pen.arc(s.x, s.y, s.size * 0.45 * (0.5 + left), 0, Math.PI * 2);
        pen.fill();
      }
      frame = all.current.length > 0 ? requestAnimationFrame(draw) : 0; // rests while there is nothing to draw
    };
    wake.current = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(draw); } };
    fit();
    window.addEventListener("resize", fit);
    return () => { cancelAnimationFrame(frame); wake.current = () => undefined; window.removeEventListener("resize", fit); };
  }, []);
  return <canvas ref={canvas} className="bola-guide-sky" aria-hidden="true" />;
}

/** A four-pointed star. */
function star(pen: CanvasRenderingContext2D, x: number, y: number, r: number) {
  const waist = r * 0.22;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, d = i % 2 === 0 ? r : waist;
    if (i === 0) pen.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d); else pen.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  pen.closePath();
}

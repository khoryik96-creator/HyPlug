import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { guideBall } from "../guide/flight";
import { GuideSky, type Sky } from "../guide/GuideSky";
import { calm, homeNow, useOverPage } from "../guide/overPage";
import { BolaFace } from "./BolaFace";
import { FLYBY_MS, flybyAt } from "./flybyWay";
import "../guide/guide.css";

const WAIT_MS = 2500; // at home, for the browser to make the trail ready: some take a second the first time

/**
 * Bola's ball leaves its place, flies once round the page with its trail and
 * goes home (1.279.0): how a look chosen in Settings shows itself. The page
 * underneath works as always. With reduced motion asked for it stays home.
 */
export function BolaFlyby({ onEnd }: { onEnd: () => void }) {
  return createPortal(<Round onEnd={onEnd} />, useOverPage("bola-guide"));
}

function Round({ onEnd }: { onEnd: () => void }) {
  const ball = useRef<HTMLSpanElement>(null);
  const sky = useRef<Sky>(null);
  const ended = useRef(onEnd);
  const [start] = useState(homeNow);
  useEffect(() => { ended.current = onEnd; });
  useEffect(() => {
    if (calm()) { ended.current(); return; }
    let asked: number | null = null, began: number | null = null, frame = 0;
    const fly = (now: number) => {
      asked ??= now;
      if (began === null && now - asked < WAIT_MS && sky.current?.ready?.() === false) { frame = requestAnimationFrame(fly); return; }
      began ??= now;
      const t = (now - began) / FLYBY_MS;
      if (t >= 1) { ended.current(); return; }
      const at = flybyAt(t, start, { w: window.innerWidth, h: window.innerHeight });
      if (ball.current) ball.current.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      sky.current?.sparkle(at, 3);
      frame = requestAnimationFrame(fly);
    };
    frame = requestAnimationFrame(fly);
    return () => { cancelAnimationFrame(frame); };
  }, [start]);
  const across = guideBall();
  return (
    <>
      <GuideSky skyRef={sky} />
      <span ref={ball} className="bola-guide-ball" aria-hidden="true"
        style={{ width: across, height: across, margin: -across / 2, transform: `translate(${String(start.x)}px, ${String(start.y)}px)` }}>
        <span className="bola-orb"><BolaFace /></span>
      </span>
    </>
  );
}

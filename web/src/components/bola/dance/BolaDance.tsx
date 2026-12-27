import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { guideBall } from "../guide/flight";
import { GuideSky, type Sky } from "../guide/GuideSky";
import { calm, homeNow, useOverPage } from "../guide/overPage";
import { BolaFace } from "../look/BolaFace";
import { paintBall, paintLights } from "./discoBall";
import { BEAT, DANCE, FLY, middleOf, type Pose, poseAt, radiusIn, turnAt } from "./moves";
import "../guide/guide.css";
import "./dance.css";

const STILL = 4000; // ms: with less movement asked for, it is simply there this long
const ROOM = 1.3; // the ball's canvas is this much larger, for twinkles at its edge
const winNow = () => ({ w: window.innerWidth, h: window.innerHeight });
const penOf = (el: HTMLCanvasElement | null) => (typeof CanvasRenderingContext2D === "undefined" ? null : el?.getContext("2d") ?? null);

/**
 * Bola dances (1.268.0): asked to, the ball leaves its place, grows into a
 * disco ball in the middle of the page and dances for ten seconds, its lights
 * going round the page, then flies home. Nothing is heard. The page underneath
 * works as always: a press anywhere does what it does and ends the dance, as
 * Escape does. The light moves smoothly and nothing flashes. With reduced
 * motion set the disco ball just hangs there a moment, still.
 * onEnd: over; watched: to its end or until Escape, not left for the page.
 */
export function BolaDance({ onEnd }: { onEnd: (watched: boolean) => void }) {
  return createPortal(<Dance onEnd={onEnd} />, useOverPage("bola-guide bola-dance"));
}

function Dance({ onEnd }: { onEnd: (watched: boolean) => void }) {
  const lights = useRef<HTMLCanvasElement>(null);
  const mirrors = useRef<HTMLCanvasElement>(null);
  const ball = useRef<HTMLSpanElement>(null);
  const sky = useRef<Sky>(null);
  const ended = useRef(onEnd);
  const [start] = useState(homeNow);
  const [there, setThere] = useState(calm);
  useEffect(() => { ended.current = onEnd; });

  useEffect(() => {
    const still = calm();
    let frame = 0, began: number | null = null, now = 0, leftAt: number | null = null, watched = true, beats = 0, size = 0;
    const over = penOf(lights.current), inBall = penOf(mirrors.current);

    const draw = (pose: Pose) => {
      const win = winNow(), r = radiusIn(win), el = ball.current;
      if (lights.current && over) {
        if (lights.current.width !== win.w || lights.current.height !== win.h) { lights.current.width = win.w; lights.current.height = win.h; }
        paintLights(over, pose, r, win);
      }
      if (mirrors.current && inBall) {
        const dots = Math.min(window.devicePixelRatio || 1, 2), side = Math.round(r * 2 * ROOM * dots);
        if (size !== side) { size = side; mirrors.current.width = side; mirrors.current.height = side; }
        inBall.setTransform(1, 0, 0, 1, 0, 0); inBall.clearRect(0, 0, side, side);
        if (pose.mirrors > 0) { inBall.setTransform(dots, 0, 0, dots, side / 2, side / 2); paintBall(inBall, r, pose.turn); }
        mirrors.current.style.opacity = String(pose.mirrors);
      }
      if (el) {
        const small = guideBall() / (r * 2), scale = small + (1 - small) * pose.grown;
        el.style.width = el.style.height = `${String(r * 2)}px`; el.style.margin = `${String(-r)}px`;
        el.style.transform = `translate(${pose.x.toFixed(1)}px, ${pose.y.toFixed(1)}px) rotate(${pose.lean.toFixed(3)}rad) scale(${scale.toFixed(3)})`;
      }
    };
    const leave = (saw: boolean) => { if (leftAt === null) { leftAt = now; watched = saw; setThere(false); if (still) finish(); } };
    const finish = () => { cancelAnimationFrame(frame); ended.current(watched); };
    const step = (at: number) => {
      began ??= at;
      now = at - began;
      if (leftAt === null && now >= FLY + DANCE) leave(true);
      const pose = poseAt(now, leftAt, leftAt === null ? start : homeNow(), winNow());
      if (!pose) { finish(); return; }
      draw(pose);
      if (leftAt !== null || now < FLY) sky.current?.sparkle(pose, 2);
      else {
        setThere(true);
        const beat = Math.floor((now - FLY) / BEAT);
        if (beat > beats) { beats = beat; if (beat % 2 === 0) sky.current?.sparkle(pose, 16, true, radiusIn(winNow())); }
      }
      frame = requestAnimationFrame(step);
    };

    let done = 0;
    if (still) {
      const hang = () => { draw({ ...middleOf(winNow()), grown: 1, mirrors: 1, lights: 1, turn: turnAt(2600), lean: 0 }); };
      hang();
      window.addEventListener("resize", hang);
      done = window.setTimeout(() => { leave(true); }, STILL);
      frame = 0;
      const press = () => { leave(false); };
      const esc = escaping(() => { leave(true); });
      document.addEventListener("pointerdown", press, true); document.addEventListener("keydown", esc, true);
      return () => { window.clearTimeout(done); window.removeEventListener("resize", hang); document.removeEventListener("pointerdown", press, true); document.removeEventListener("keydown", esc, true); };
    }
    frame = requestAnimationFrame(step);
    const press = () => { leave(false); };
    const esc = escaping(() => { leave(true); });
    document.addEventListener("pointerdown", press, true); document.addEventListener("keydown", esc, true);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("pointerdown", press, true); document.removeEventListener("keydown", esc, true); };
  }, [start]);

  return (
    <>
      <div className={`bola-dance-dim${there ? " on" : ""}`} aria-hidden="true" />
      <canvas ref={lights} className="bola-guide-sky" aria-hidden="true" />
      <span ref={ball} className="bola-guide-ball bola-dance-ball" aria-hidden="true" style={{ transform: `translate(${String(start.x)}px, ${String(start.y)}px) scale(0)` }}>
        <span className="bola-orb"><BolaFace /></span>
        <canvas ref={mirrors} style={{ inset: `${String((1 - ROOM) * 50)}%`, width: `${String(ROOM * 100)}%`, height: `${String(ROOM * 100)}%` }} />
      </span>
      <GuideSky skyRef={sky} />
      <p className={`bola-dance-says${there ? " on" : ""}`} role="status">Bola is dancing. Press anywhere to stop.</p>
    </>
  );
}

const escaping = (leave: () => void) => (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); leave(); } };

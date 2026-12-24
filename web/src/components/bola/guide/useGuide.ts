import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { goTo } from "../../../leaveGuard";
import type { Vec } from "../bolaThrow";
import { boxOf, findTarget, isOpen, onScreen, seenAs } from "./findTarget";
import { along, distance, ease, flightMs, QUICK_MS, readingMs, standBy } from "./flight";
import type { Sky } from "./GuideSky";
import { onRecord } from "./guideAsk";
import type { Step, Tour } from "./guideTypes";
import { isAt } from "./places";

/** looking: for what the step names; flying to it; there; lost: it is not on the page; stayed: the page asked to be kept; home: flying back. */
export type Phase = "looking" | "flying" | "there" | "lost" | "stayed" | "home";
export type Lit = { left: number; top: number; right: number; bottom: number };

const LOOK_FOR = 8000; // ms: a page may still be loading
const LOOK_FOR_MAYBE = 1200;
const GONE_FOR = 1500; // ms: what was shown has left the page this long: lost
const LOOK_EVERY = 90;

const win = () => ({ w: window.innerWidth, h: window.innerHeight });
const calm = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const pageNow = () => window.location.hash;
const over = (stop: AbortSignal) => stop.aborted;
const nextFrame = () => new Promise<number>((r) => { requestAnimationFrame(r); });
const wait = (ms: number, stop: AbortSignal) => new Promise<void>((r) => {
  const t = window.setTimeout(r, ms);
  stop.addEventListener("abort", () => { window.clearTimeout(t); r(); }, { once: true });
});

/** What is lit: the thing itself, or the whole list a record is chosen from; what of it is in the window. */
function litBox(el: HTMLElement, step: Step): Lit {
  const r = boxOf(step.pick ? el.closest<HTMLElement>("table") ?? el : el), w = win();
  return { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, w.w), bottom: Math.min(r.bottom, w.h) };
}

/** Whether something a later step needs is there already: a step that may be passed by is not waited for then. */
function laterIsThere(steps: readonly Step[], i: number): boolean {
  for (const s of steps.slice(i + 1)) {
    if (s.at && findTarget(s.at)) return true;
    if (!s.maybe) return false;
  }
  return false;
}

/**
 * Takes Bola through a tutorial (1.266.0): finds what each step names, flies
 * there, and either opens it (a page, a tab, a form) after it could be read,
 * or waits for the person: Next, or their own click on what is shown.
 */
export function useGuide({ tour, start, home, ballRef, skyRef, onEnd }: {
  tour: Tour; /** Where the ball is when it sets off, and where it goes back to (centres). */ start: Vec; home: () => Vec;
  ballRef: RefObject<HTMLElement | null>; skyRef: RefObject<Sky | null>; onEnd: () => void;
}) {
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<Phase>("looking");
  const [lit, setLit] = useState<Lit | null>(null);
  const atRef = useRef(start);
  const targetRef = useRef<HTMLElement | null>(null);
  const goRef = useRef<(theirs: boolean) => void>(() => undefined); // while Bola waits before opening something: Next, or the person opened it
  const pressingRef = useRef(false); // Bola's own click, not the person's
  const endingRef = useRef(false);
  const onEndRef = useRef(onEnd); // the page around may render again at any time: a step is not begun anew for that
  useEffect(() => { onEndRef.current = onEnd; });
  // The steps shown so far, for "2 of 5": one passed by is no longer counted, one only a phone has not before it is shown.
  const [seen, setSeen] = useState<readonly number[]>([]);
  const step = tour.steps[i];
  const last = i >= tour.steps.length - 1;

  const put = useCallback((p: Vec) => {
    atRef.current = p;
    if (ballRef.current) ballRef.current.style.transform = `translate(${String(p.x)}px, ${String(p.y)}px)`;
  }, [ballRef]);

  /** Flies to a spot, which may move meanwhile (the page still settling). */
  const fly = useCallback(async (to: () => Vec, stop: AbortSignal) => {
    const from = atRef.current, ms = flightMs(from, to());
    if (calm() || distance(from, to()) < 3) { put(to()); return; }
    const began = performance.now();
    for (let t = 0; t < 1;) {
      t = Math.min(1, ((await nextFrame()) - began) / ms);
      if (over(stop)) return;
      put(along(from, to(), ease(Math.max(0, t))));
      skyRef.current?.sparkle(atRef.current, 3);
    }
  }, [put, skyRef]);

  // Off to another step: its words show once Bola is there, never where the last one was.
  const turn = useCallback((by: 1 | -1) => { setPhase("looking"); setI((n) => n + by); }, []);
  const goOn = useCallback(() => { turn(1); }, [turn]);
  const end = useCallback((done: boolean) => {
    if (endingRef.current) return;
    endingRef.current = true;
    if (done && !calm()) skyRef.current?.sparkle(atRef.current, 40, true);
    setLit(null); setPhase("home");
    void fly(home, new AbortController().signal).then(() => { onEndRef.current(); });
  }, [fly, home, skyRef]);

  /** One step: found, flown to, and opened when it is one Bola opens. */
  const take = useCallback(async (s: Step, n: number, stop: AbortSignal) => {
    targetRef.current = null;
    if ((s.press && s.opens && isAt(s.opens, pageNow())) || (s.pick && onRecord(s.pick, pageNow()))) { goOn(); return; }
    setPhase("looking");
    // The light goes with the ball: the page may scroll or change now, and what was lit is no longer there.
    const ball = atRef.current;
    setLit((old) => old && { left: ball.x, top: ball.y, right: ball.x, bottom: ball.y });
    if (!s.press && s.opens && !goTo(s.opens)) { setPhase("stayed"); return; } // a part of a Settings page: its fold opens
    let el: HTMLElement | null = null;
    if (s.at) {
      const most = s.maybe ? LOOK_FOR_MAYBE : LOOK_FOR;
      for (let ms = 0; ms <= most; ms += LOOK_EVERY) {
        el = findTarget(s.at);
        if (el || (s.maybe && ms > 2 * LOOK_EVERY && laterIsThere(tour.steps, n))) break;
        await wait(LOOK_EVERY, stop);
        if (over(stop)) return;
      }
      if (!el) {
        setLit(null);
        if (s.maybe) goOn(); else setPhase("lost");
        return;
      }
      if (s.press && isOpen(el)) { goOn(); return; }
      const r = el.getBoundingClientRect();
      if ((r.top < 70 || r.bottom > win().h - 40) && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "center" });
      await nextFrame();
      if (over(stop)) return;
    }
    targetRef.current = el;
    setPhase("flying");
    const found = el;
    setLit((old) => old && found && litBox(found, s));
    await fly(() => (found ? standBy(boxOf(found), win()) : { x: Math.max(24, win().w / 2 - 190), y: win().h / 2 - 90 }), stop);
    if (over(stop)) return;
    if (found && s.press && (!onScreen(found) || isOpen(found))) { goOn(); return; } // the person was quicker
    setLit(found && litBox(found, s));
    setSeen((old) => [...old.filter((k) => k < n), n]);
    setPhase("there");
    if (!s.press || !found) return;
    const theirs = await Promise.race([
      wait(tour.quick ? QUICK_MS : calm() ? 2600 : readingMs(s.say), stop).then(() => false),
      new Promise<boolean>((r) => { goRef.current = r; }),
    ]);
    if (over(stop)) return;
    if (!calm()) skyRef.current?.sparkle(atRef.current, 22, true);
    if (!theirs) { pressingRef.current = true; found.click(); pressingRef.current = false; }
    if (s.opens) {
      const to = s.opens;
      for (let ms = 0; ms < LOOK_FOR_MAYBE && !isAt(to, pageNow()); ms += LOOK_EVERY) {
        await wait(LOOK_EVERY, stop);
        if (over(stop)) return;
      }
      if (!isAt(to, pageNow())) { setLit(null); setPhase("stayed"); return; } // a call being recorded: the person kept the page
    }
    goOn();
  }, [fly, goOn, skyRef, tour]);

  useEffect(() => {
    const ctl = new AbortController();
    void Promise.resolve().then(() => {
      if (ctl.signal.aborted) return;
      if (step) void take(step, i, ctl.signal); else end(true);
    });
    return () => { ctl.abort(); };
  }, [step, i, take, end]);

  // While something is shown: it stays lit as the page scrolls or settles, and the person's own click on it goes on
  // (a layout effect: listening from the moment it is shown).
  useLayoutEffect(() => {
    if (phase !== "there" || !step) return;
    let frame = 0, goneSince = 0, soon = 0, went = false;
    const follow = (now: number) => {
      frame = requestAnimationFrame(follow);
      if (!step.at || went) return;
      let el = targetRef.current;
      if (!el?.isConnected || !onScreen(el)) { el = findTarget(step.at); targetRef.current = el; }
      if (!el) { goneSince ||= now; if (now - goneSince > GONE_FOR) { setLit(null); setPhase("lost"); } return; }
      goneSince = 0;
      const box = litBox(el, step);
      setLit((old) => (old && Math.abs(old.left - box.left) + Math.abs(old.top - box.top) + Math.abs(old.right - box.right) + Math.abs(old.bottom - box.bottom) < 1 ? old : box));
      put(standBy(boxOf(el), win()));
    };
    frame = requestAnimationFrame(follow);
    const picked = () => { if (step.pick && onRecord(step.pick, pageNow()) && !went) { went = true; goOn(); } };
    const theirs = (e: Event) => {
      const el = targetRef.current, role = step.at?.role;
      if (went || pressingRef.current || !el || !(e.target instanceof Node) || step.pick || role === "box" || (e.type === "change") !== (role === "list")) return;
      if (!seenAs(el).contains(e.target)) return;
      went = true;
      if (step.press) goRef.current(true); else soon = window.setTimeout(goOn, 450);
    };
    document.addEventListener("click", theirs, true);
    document.addEventListener("change", theirs, true);
    window.addEventListener("hashchange", picked);
    return () => {
      cancelAnimationFrame(frame); window.clearTimeout(soon);
      document.removeEventListener("click", theirs, true); document.removeEventListener("change", theirs, true);
      window.removeEventListener("hashchange", picked);
    };
  }, [phase, step, goOn, put]);

  const before = tour.steps[i - 1];
  const nth = seen.filter((k) => k < i).length + 1;
  return {
    i, phase, lit, step, last, nth, of: nth + tour.steps.slice(i + 1).filter((s) => s.maybe !== "phone").length,
    /** Next: goes on, opens it at once, or opens the record shown. */
    next: () => {
      if (phase === "there" && step?.press) { goRef.current(false); return; }
      const record = phase === "there" && step?.pick ? targetRef.current?.getAttribute("href") : null;
      if (record) { if (!goTo(record)) { setLit(null); setPhase("stayed"); } return; }
      if (last) end(true); else goOn();
    },
    /** Back to the step before, when nothing was opened in between. */
    back: before && !before.press && !before.pick && !before.maybe ? () => { turn(-1); } : null,
    stop: () => { end(false); },
  };
}

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { goTo } from "../../../leaveGuard";
import type { Vec } from "../bolaThrow";
import { boxOf, findTarget, isOpen, onScreen, pageLoading, pressable, seenAs } from "./findTarget";
import { along, distance, ease, flightMs, QUICK_MS, readingMs, standBy } from "./flight";
import type { Sky } from "./GuideSky";
import { inPart, onRecord } from "./guideAsk";
import type { Step, Tour } from "./guideTypes";
import { isAt } from "./places";

/** looking: for what the step names; flying to it; there; lost: it is not on the page; stayed: the page asked to be kept; home: flying back. */
export type Phase = "looking" | "flying" | "there" | "lost" | "stayed" | "home";
export type Lit = { left: number; top: number; right: number; bottom: number };

const LOOK_FOR = 8000; // ms
const LOOK_FOR_MAYBE = 1200; // once the page has loaded
const LOADING_AT_MOST = 25_000; // a page still loading is waited for this long
const PASS_AFTER = 900; // what opens a form may be passed by once what is in it was there this long
const GONE_FOR = 1500; // ms: what was shown has left the page this long: lost
const LOOK_EVERY = 90;
const SETTLES = 2000; // ms: what loads above it may push it out of the window this long after Bola is there
const DRAWN = 150; // ms: another page is drawn by then, and what was on the last one is gone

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

/** What a step names, on the page now. What sends a form is not what opens one, though both say "Add job". */
const seek = (s: Step) => (s.at ? findTarget(s.at, undefined, s.press ? pressable : onScreen) : null);

/** Whether something a later step needs is there already: a step that may be passed by is not waited for then. */
function laterIsThere(steps: readonly Step[], i: number): boolean {
  for (const s of steps.slice(i + 1)) {
    if (seek(s)) return true;
    if (!s.maybe) return false;
  }
  return false;
}

/** Whether the person is where this step leads: its page is open, or a record of their choice. */
const isDone = (s: Step) => Boolean((s.press && s.opens && isAt(s.opens, pageNow())) || (s.into && inPart(s.into, pageNow())) || (s.pick && onRecord(s.pick, pageNow())));
/** Scrolls to it when it is not in the window: down the page, or along a strip of tabs a phone shows part of. Never for what
 * is in the top bar: it is always there, and any scroll shuts its menus (Reports, the first under More). */
function bringIn(el: HTMLElement) {
  if (el.closest(".topbar") || typeof el.scrollIntoView !== "function") return;
  const r = seenAs(el).getBoundingClientRect(), w = win(), down = r.top < 70 || r.bottom > w.h - 40, along = r.left < 0 || r.right > w.w;
  if (down || along) seenAs(el).scrollIntoView({ block: down ? "center" : "nearest", inline: along ? "center" : "nearest" });
}
/** The page a link in HyPlug leads to. */
const leadsTo = (el: HTMLElement) => (/^#\//.exec(el.getAttribute("href") ?? "") ? el.getAttribute("href") : null);

/**
 * Takes Bola through a tutorial (1.266.0): finds what each step names, flies
 * there, and either opens it (a page, a tab, a form) after it could be read,
 * or waits for the person: Next, or their own click on what is shown.
 */
export function useGuide({ tour, start, home, ballRef, skyRef, onEnd, loading }: {
  tour: Tour; /** Where the ball is when it sets off, and where it goes back to (centres). */ start: Vec; home: () => Vec;
  ballRef: RefObject<HTMLElement | null>; skyRef: RefObject<Sky | null>; onEnd: () => void;
  /** Whether what the page shows is still being fetched for the first time: a slow connection is not a missing button. */ loading: () => boolean;
}) {
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<Phase>("looking");
  const [lit, setLit] = useState<Lit | null>(null);
  const atRef = useRef(start);
  const targetRef = useRef<HTMLElement | null>(null);
  const goRef = useRef<(theirs: boolean) => void>(() => undefined); // while Bola waits before opening something: Next, or the person opened it
  const pressingRef = useRef(false); // Bola's own click, not the person's
  const endingRef = useRef(false);
  const underWayRef = useRef<AbortController | null>(null); // the step being taken: Stop stops it too
  const shownRef = useRef(0); // things flown to so far
  const onEndRef = useRef(onEnd); // the page around may render again at any time: a step is not begun anew for that
  const loadingRef = useRef(loading);
  useEffect(() => { onEndRef.current = onEnd; loadingRef.current = loading; });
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
    underWayRef.current?.abort();
    if (done && !calm()) skyRef.current?.sparkle(atRef.current, 40, true);
    setLit(null); setPhase("home");
    void fly(home, new AbortController().signal).then(() => { onEndRef.current(); });
  }, [fly, home, skyRef]);

  /** What the step names, waited for while the page loads; "past": there is no need of it, what comes after it is there; null: not here. */
  const look = useCallback(async (s: Step, n: number, stop: AbortSignal): Promise<HTMLElement | "past" | null> => {
    const began = performance.now();
    let loaded = began;
    for (;;) {
      const el = seek(s);
      if (el || isDone(s)) return el ?? "past";
      const now = performance.now(), ms = now - began, busy = pageLoading() || loadingRef.current();
      if (busy) loaded = now;
      else if ((s.maybe || s.press) && ms > (s.maybe ? 2 * LOOK_EVERY : PASS_AFTER) && laterIsThere(tour.steps, n)) return "past";
      if (busy ? ms > LOADING_AT_MOST : s.maybe ? now - loaded > LOOK_FOR_MAYBE : ms > LOOK_FOR && now - loaded > LOOK_FOR_MAYBE) return null;
      await wait(LOOK_EVERY, stop);
      if (over(stop)) return null;
    }
  }, [tour]);

  /** One step: found, flown to, and opened when it is one Bola opens. */
  const take = useCallback(async (s: Step, n: number, stop: AbortSignal) => {
    targetRef.current = null;
    if (isDone(s)) { goOn(); return; }
    setPhase("looking");
    // The light goes with the ball: the page may scroll or change now, and what was lit is no longer there.
    const ball = atRef.current;
    setLit((old) => old && { left: ball.x, top: ball.y, right: ball.x, bottom: ball.y });
    if (!s.press && s.opens && !goTo(s.opens)) { setPhase("stayed"); return; } // a part of a Settings page: its fold opens
    let found: HTMLElement | null = null;
    for (let tries = 0; tries < 4; tries++) {
      if (s.at) {
        const el = await look(s, n, stop);
        if (over(stop)) return;
        if (el === "past" || (el && s.press && isOpen(el))) { goOn(); return; }
        if (!el) {
          setLit(null);
          // What only some pages have is passed by, unless there was nothing else to show.
          if (s.maybe && (shownRef.current > 0 || n < tour.steps.length - 1)) goOn(); else setPhase("lost");
          return;
        }
        bringIn(el);
        await nextFrame();
        if (over(stop)) return;
        found = el;
      }
      targetRef.current = found;
      setPhase("flying");
      const to = found;
      setLit((old) => old && to && litBox(to, s));
      await fly(() => (to ? standBy(boxOf(to), win()) : { x: Math.max(24, win().w / 2 - 190), y: win().h / 2 - 90 }), stop);
      if (over(stop)) return;
      if (isDone(s) || (to && s.press && isOpen(to))) { goOn(); return; } // the person was quicker
      if (!to || onScreen(to)) break;
      setPhase("looking"); // the page drew it anew meanwhile: looked for again
    }
    const before = pageNow();
    if (found) shownRef.current++;
    setLit(found && litBox(found, s));
    setSeen((old) => [...old.filter((k) => k < n), n]);
    setPhase("there");
    if (!s.press || !found) return;
    const theirs = await Promise.race([
      wait(tour.quick ? QUICK_MS : calm() ? 2600 : readingMs(s.say), stop).then(() => false),
      new Promise<boolean>((r) => { goRef.current = r; }),
    ]);
    if (over(stop)) return;
    const el = targetRef.current && pressable(targetRef.current) ? targetRef.current : seek(s);
    if (!theirs && !el && s.opens && !goTo(s.opens)) { setLit(null); setPhase("stayed"); return; } // its link has gone (a menu shut): opened all the same
    if (!theirs && (!el || isOpen(el))) { await wait(pageNow() === before ? 0 : DRAWN, stop); if (!over(stop)) goOn(); return; } // open already, by the person
    const to = s.opens ?? (el && leadsTo(el));
    if (!calm()) skyRef.current?.sparkle(atRef.current, 22, true);
    if (!theirs && el) { pressingRef.current = true; el.click(); pressingRef.current = false; }
    if (to && !isAt(to, before)) {
      for (let ms = 0; ms < LOOK_FOR_MAYBE && pageNow() === before; ms += LOOK_EVERY) {
        await wait(LOOK_EVERY, stop);
        if (over(stop)) return;
      }
      if (pageNow() === before) { setLit(null); setPhase("stayed"); return; } // a call being recorded: the person kept the page
    }
    if (pageNow() !== before) await wait(DRAWN, stop); // the page left had jobs and candidates to press too
    if (over(stop)) return;
    goOn();
  }, [fly, goOn, look, skyRef, tour]);

  useEffect(() => {
    const ctl = new AbortController();
    underWayRef.current = ctl;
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
    const since = performance.now();
    let frame = 0, goneSince = 0, soon = 0, went = false, scrolling = false;
    const follow = (now: number) => {
      frame = requestAnimationFrame(follow);
      if (!step.at || went) return;
      if (step.pick && onRecord(step.pick, pageNow())) { went = true; goOn(); return; } // opened: by them, or by Open this one
      let el = targetRef.current;
      if (!el?.isConnected || !onScreen(el)) { el = seek(step); targetRef.current = el; }
      if (!el) { if (pageLoading() || loadingRef.current()) goneSince = 0; else goneSince ||= now; if (!step.press && goneSince && now - goneSince > GONE_FOR) { setLit(null); setPhase("lost"); } return; }
      goneSince = 0;
      if (!scrolling && now - since < SETTLES) bringIn(el);
      const box = litBox(el, step);
      setLit((old) => (old && Math.abs(old.left - box.left) + Math.abs(old.top - box.top) + Math.abs(old.right - box.right) + Math.abs(old.bottom - box.bottom) < 1 ? old : box));
      put(standBy(boxOf(el), win()));
    };
    frame = requestAnimationFrame(follow);
    const theirs = (e: Event) => {
      const el = targetRef.current, role = step.at?.role;
      if (went || pressingRef.current || !el || !(e.target instanceof Node) || step.pick || role === "box" || (e.type === "change") !== (role === "list")) return;
      if (!seenAs(el).contains(e.target)) return;
      went = true;
      if (step.press) goRef.current(true); else soon = window.setTimeout(goOn, 450);
    };
    const scrolls = () => { scrolling = true; }; // the person looks around: left to them
    for (const kind of ["wheel", "touchmove"]) document.addEventListener(kind, scrolls, { capture: true, passive: true });
    document.addEventListener("click", theirs, true);
    document.addEventListener("change", theirs, true);
    return () => {
      cancelAnimationFrame(frame); window.clearTimeout(soon);
      for (const kind of ["wheel", "touchmove"]) document.removeEventListener(kind, scrolls, { capture: true });
      document.removeEventListener("click", theirs, true); document.removeEventListener("change", theirs, true);
    };
  }, [phase, step, goOn, put]);

  const before = tour.steps[i - 1];
  const nth = seen.filter((k) => k < i).length + 1;
  return {
    i, phase, lit, step, last, nth, of: nth + tour.steps.slice(i + 1).filter((s) => s.maybe !== "phone").length,
    /** Next: goes on, opens it at once, or opens the record shown. */
    next: () => {
      if (phase === "there" && step?.press) { goRef.current(false); return; }
      if (phase === "there" && step?.pick) { // never on without a record: the rest happens on its page
        const record = (targetRef.current?.isConnected ? targetRef.current : seek(step))?.getAttribute("href");
        if (record && !goTo(record)) { setLit(null); setPhase("stayed"); }
        return;
      }
      if (last) end(true); else goOn();
    },
    /** Back to the step before, when nothing was opened in between. */
    back: before && !before.press && !before.pick && !before.maybe ? () => { turn(-1); } : null,
    stop: () => { end(false); },
  };
}

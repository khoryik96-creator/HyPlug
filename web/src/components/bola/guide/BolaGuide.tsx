import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { Vec } from "../bolaThrow";
import { BolaFace } from "../look/BolaFace";
import { guideBall, wordsAt } from "./flight";
import { GuideSky, type Sky } from "./GuideSky";
import type { Tour } from "./guideTypes";
import { homeNow, useOverPage } from "./overPage";
import { useGuide } from "./useGuide";
import "./guide.css";

const PAD = 6; // px of light around what is shown

/**
 * Bola shows how (1.266.0): the ball leaves its place and flies over the page,
 * its trail behind it, to each thing the tutorial names. The rest of the page
 * dims, Bola's words stand beside it, and the page underneath still works.
 * Escape or Stop ends it. With reduced motion set there is no flight and there
 * is no trail: the light and the words just move on.
 */
export function BolaGuide({ tour, onEnd, loading = () => false }: { tour: Tour; onEnd: () => void; loading?: () => boolean }) {
  return createPortal(<Flight tour={tour} onEnd={onEnd} loading={loading} />, useOverPage("bola-guide"));
}

const TYPING = "input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]:not([contenteditable=false])";

function Flight({ tour, onEnd, loading }: { tour: Tour; onEnd: () => void; loading: () => boolean }) {
  const ballRef = useRef<HTMLSpanElement>(null);
  const skyRef = useRef<Sky>(null);
  const words = useRef<HTMLDivElement>(null);
  const forward = useRef<HTMLButtonElement>(null);
  const [start] = useState(homeNow);
  const { i, phase, lit, step, last, nth, of, next, back, stop } = useGuide({ tour, start, home: homeNow, ballRef, skyRef, onEnd, loading });
  const [spot, setSpot] = useState<Vec | null>(null);
  const shown = phase === "there" || phase === "lost" || phase === "stayed";
  const says = phase === "stayed" ? "You chose to stay on this page, so I'll stop here. Ask me again when you're ready."
    : phase === "lost" ? step?.missing ?? "I can't see that on this page. It may not be there for this one, or your role may not have it." : step?.say ?? "";

  useLayoutEffect(() => {
    if (!shown || !words.current) return;
    const { width, height } = words.current.getBoundingClientRect();
    const at = wordsAt(lit, { w: width, h: height }, { w: window.innerWidth, h: window.innerHeight }, step?.at?.role === "box");
    setSpot((old) => (old && old.x === at.x && old.y === at.y ? old : at));
  }, [shown, lit, says, step]);

  // The keyboard goes on with Enter, unless the person is typing in what is shown. (The words can be seen, and so
  // focused, once they have their place: on the first step that is a moment after it is reached.)
  const visible = shown && spot !== null;
  useEffect(() => {
    if (!visible) return;
    // A dialog Bola opened has put the keyboard on a button of its own: taken from there too.
    if (!document.activeElement?.closest(TYPING) || document.activeElement.closest(".bola-chat")) forward.current?.focus({ preventScroll: true });
  }, [visible, i]);

  const stopNow = useRef(stop);
  useEffect(() => { stopNow.current = stop; });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stopNow.current(); } };
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("keydown", esc, true); };
  }, []);

  const over = phase === "lost" || phase === "stayed";
  const across = guideBall();
  return (
    <>
      <div className={`bola-guide-light${lit ? " on" : ""}${phase === "flying" ? " moving" : ""}${phase === "home" ? " off" : ""}`} aria-hidden="true"
        style={lit ? { left: lit.left - PAD, top: lit.top - PAD, width: lit.right - lit.left + PAD * 2, height: lit.bottom - lit.top + PAD * 2 } : undefined} />
      <GuideSky skyRef={skyRef} />
      <span ref={ballRef} className={`bola-guide-ball${phase === "there" && step?.press ? " pressing" : ""}`} aria-hidden="true"
        style={{ width: across, height: across, margin: -across / 2, transform: `translate(${String(start.x)}px, ${String(start.y)}px)` }}>
        <span className="bola-orb"><BolaFace thinking={phase === "flying"} /></span>
      </span>
      {phase !== "home" && (
        <div ref={words} className={`bola-guide-words${visible ? " shown" : ""}`} role="dialog" aria-label={`Bola shows you: ${tour.title}`}
          style={spot ? { left: spot.x, top: spot.y } : undefined}>
          <p className="bola-guide-title"><strong>{tour.title}</strong>{of > 1 && <span>{nth} of {of}</span>}</p>
          <p className="bola-guide-say" aria-live="polite">{shown ? says : ""}</p>
          <div className="bola-guide-buttons">
            <button type="button" className="link" onClick={stop}>{over || last ? "Close" : "Stop"}</button>
            {back && !over && <button type="button" className="link" onClick={back}>Back</button>}
            {!over && <button ref={forward} type="button" className="primary" onClick={next}>
              {last ? "Got it" : step?.pick ? "Open this one" : step?.press ? "Go on" : "Next"}</button>}
          </div>
        </div>
      )}
    </>
  );
}

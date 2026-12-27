import { useEffect, useRef, useState } from "react";

import { showFace } from "./faces";
import { type BolaLook, useShownLook } from "./looks";
import { canDraw } from "./painter";
import "./look.css";

/**
 * What is on Bola's ball or orb (1.279.0): the look the person chose, drawn
 * and moving; faster while Bola thinks. The classic look, and a browser that
 * cannot draw the others, has the coloured CSS ball with its shine, as before.
 * look: this one instead of the person's own (to choose from in Settings);
 * still: one picture of it, for the many little orbs beside records.
 */
export function BolaFace({ thinking = false, still = false, look: only }: { thinking?: boolean; still?: boolean; look?: BolaLook | undefined }) {
  const look = useShownLook(only);
  const drawn = look === "classic" || !canDraw() ? "classic" : look; // undefined: not known yet
  const canvas = useRef<HTMLCanvasElement>(null);
  const face = useRef<ReturnType<typeof showFace> | null>(null);
  const [shown, setShown] = useState(false); // its first picture fades in; another look then takes over from it
  useEffect(() => {
    if (!drawn || drawn === "classic" || !canvas.current) return;
    const f = showFace(canvas.current, drawn, still, () => { setShown(true); });
    face.current = f;
    return () => { f.stop(); face.current = null; };
  }, [drawn, still]);
  useEffect(() => { face.current?.busy(thinking); }, [thinking, drawn, still]);
  if (drawn === "classic") return <span className="bola-shine" aria-hidden="true" />;
  return <canvas ref={canvas} className={`bola-face${shown ? " on" : ""}`} aria-hidden="true" />;
}

import { type RefObject, useEffect, useRef } from "react";

import type { DrawnLook } from "./looks";
import { type Trail, trailIn } from "./trailSky";
import "./look.css";

/** Where the trail of Bola's ball is drawn (1.279.0): over the page, and nothing in it can be pressed. r: the ball's radius, px. */
export function BolaTrail({ look, r, trailRef }: { look: DrawnLook; r: number; trailRef: RefObject<Trail | null> }) {
  const host = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const trail = trailIn(host.current, look, r);
    trailRef.current = trail;
    return () => { trail.stop(); if (trailRef.current === trail) trailRef.current = null; };
  }, [look, r, trailRef]);
  return <span ref={host} className="bola-trail" aria-hidden="true" />;
}

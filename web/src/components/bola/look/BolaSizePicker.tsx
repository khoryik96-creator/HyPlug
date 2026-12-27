import { useEffect, useRef, useState } from "react";

import { ErrorMessage } from "../../ErrorMessage";
import { LARGEST, showSize, SIZE_STEP, SMALLEST, START_SIZE } from "../bolaSize";
import { useBolaSize } from "./useOwnBola";

/**
 * Settings › Bola: how large Bola's ball is (1.282.0), a slider. The ball in
 * the top bar follows it while it is moved; let go, the size is saved with the
 * person's own settings, and nobody else's Bola changes.
 */
export function BolaSizePicker() {
  const { size, choose, saved, error } = useBolaSize();
  const [held, setHeld] = useState<number | null>(null); // where the slider is, until that size is saved (or could not be)
  const slider = useRef<HTMLInputElement>(null);
  const now = held ?? size ?? START_SIZE;
  const shown = held ?? size;
  useEffect(() => { if (shown !== undefined) showSize(shown); }, [shown]);
  const pick = (to: number) => {
    const letGo = () => { setHeld((h) => (h === to ? null : h)); }; // not one it was moved to meanwhile
    setHeld(to);
    if (to === size) letGo(); else choose(to, letGo);
  };
  const last = useRef({ pick, size });
  useEffect(() => { last.current = { pick, size }; });
  useEffect(() => () => { showSize(last.current.size); }, []); // left while sliding: as it was
  // The browser's own change event: once, when the slider is let go (React's onChange is told of every step).
  useEffect(() => {
    const el = slider.current;
    if (!el) return;
    const done = () => { last.current.pick(Number(el.value)); };
    el.addEventListener("change", done);
    return () => { el.removeEventListener("change", done); };
  }, []);
  return (
    <div className="bola-size">
      <h4><label htmlFor="bola-size">Bola's size</label></h4>
      <div className="bola-size-row">
        <span className="bola-size-slide">
          <span aria-hidden="true">Small</span>
          <input ref={slider} id="bola-size" type="range" min={SMALLEST} max={LARGEST} step={SIZE_STEP} value={now} disabled={size === undefined}
            aria-valuetext={`${String(now)} pixels across`} onChange={(e) => { setHeld(Number(e.target.value)); }} />
          <span aria-hidden="true">Large</span>
        </span>
        {size !== undefined && now !== START_SIZE && <button type="button" className="secondary small" onClick={() => { slider.current?.focus(); pick(START_SIZE); }}>Back to normal</button>}
      </div>
      <p className="muted" role="status">{saved && !error && held === null ? "Saved." : "Bola in the top bar changes as you slide."}</p>
      <ErrorMessage error={error} />
    </div>
  );
}

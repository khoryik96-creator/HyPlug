// For tests: jsdom draws nothing, so these stand in for a CV's own pages
// (CvPages.tsx). They say what they were given, and what a test wants of them.
// Used with vi.mock(".../cvPages/CvPages", () => import(".../cvPages/standInPages")).
import { useEffect, useRef } from "react";

import type { CvPages as RealPages } from "./CvPages";

/** What the pages find: whether they hold words at all, the word at each place, and whether they can be drawn. */
export const drawn = { written: true, places: [] as string[], fails: false };
export const drawAsUsual = () => { Object.assign(drawn, { written: true, places: [], fails: false }); };

export function CvPages({ title, zoom, words, at, asked, onPages, onMarks, onZoom, onFail }: Parameters<typeof RealPages>[0]) {
  const tell = useRef({ onPages, onMarks, onZoom, onFail }); // as the real one: told once, whatever is drawn again
  useEffect(() => { tell.current = { onPages, onMarks, onZoom, onFail }; });
  useEffect(() => {
    if (drawn.fails) { tell.current.onFail(new Error("a password")); return; }
    tell.current.onPages?.(2);
  }, []);
  const marked = words.join(",");
  useEffect(() => { if (!drawn.fails && marked) tell.current.onMarks?.({ written: drawn.written, places: drawn.places }); }, [marked]);
  useEffect(() => { if (!drawn.fails) tell.current.onZoom?.(zoom ?? 0.93); }, [zoom]);
  return <div role="document" aria-label={title} data-words={marked} data-at={at} data-asked={asked} data-zoom={zoom ?? "wide"} />;
}

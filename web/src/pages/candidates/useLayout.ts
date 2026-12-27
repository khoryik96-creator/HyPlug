// How the CVs beside the list are laid out, by the page's own width (a mail or
// calendar pane may be docked beside it), not the window's: list and CV take
// turns on a phone; one under the other when there is a little more; else side
// by side.
import { type RefObject, useLayoutEffect, useState } from "react";

export type Layout = "turns" | "stacked" | "side";

const layoutOf = (width: number): Layout => (width < 760 ? "turns" : width < 1000 ? "stacked" : "side");

export function useLayout(area: RefObject<HTMLElement | null>): Layout {
  const [layout, setLayout] = useState<Layout>("side");
  useLayoutEffect(() => {
    const el = area.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    // Hidden (another page is shown) it has no width: as it was.
    const measure = () => { if (el.clientWidth > 0) setLayout(layoutOf(el.clientWidth)); };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => { sizes.disconnect(); };
  }, [area]);
  return layout;
}

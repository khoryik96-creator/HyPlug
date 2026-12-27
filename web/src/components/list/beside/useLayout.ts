// How a list and what is open beside it are laid out, by the page's own width
// (a mail or calendar pane may be docked beside it), not the window's: they take
// turns on a phone; one under the other when there is a little more; else side
// by side.
import { type RefObject, useLayoutEffect, useState } from "react";

export type Layout = "turns" | "stacked" | "side";

const layoutOf = (width: number): Layout => (width < 760 ? "turns" : width < 1000 ? "stacked" : "side");

/** null: not measured yet (before the first drawing). */
export function useLayout(area: RefObject<HTMLElement | null>): Layout | null {
  const [layout, setLayout] = useState<Layout | null>(null);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return undefined;
    // Hidden (another page is shown) it has no width: as it was.
    const measure = () => { setLayout((was) => (el.clientWidth > 0 ? layoutOf(el.clientWidth) : was ?? "side")); };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => { sizes.disconnect(); };
  }, [area]);
  return layout;
}

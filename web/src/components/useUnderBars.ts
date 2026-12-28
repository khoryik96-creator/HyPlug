import { useEffect, useState } from "react";

const barsNow = () => [".topbar", ".open-tabs"].flatMap((s) => document.querySelector<HTMLElement>(s) ?? []);
const heightOf = (bars: HTMLElement[]) => bars.reduce((sum, b) => sum + b.offsetHeight, 0);

/** Brings a panel that stands higher or lower than the window shows up under the bars kept at its top. */
export function bringUp(panel: HTMLElement | null) {
  if (!panel) return;
  const { top, bottom } = panel.getBoundingClientRect(), bars = heightOf(barsNow());
  if (top < bars || bottom > window.innerHeight) window.scrollBy({ top: top - bars - 8, behavior: "smooth" });
}

/**
 * The height of the bars kept at the top as the page scrolls (the top bar, the open records), so a panel
 * sticks under them. The open records bar comes and goes (the first record opened, the last closed): watched for.
 */
export function useUnderBars(): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    let bars: HTMLElement[] = [];
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => { measure(); });
    function measure() { setHeight(heightOf(bars)); }
    const find = () => {
      const now = barsNow();
      if (now.length === bars.length && now.every((b, i) => b === bars[i])) return;
      bars = now;
      sizes?.disconnect();
      bars.forEach((b) => { sizes?.observe(b); });
      measure();
    };
    find();
    measure();
    const added = typeof MutationObserver === "undefined" ? null : new MutationObserver(find);
    added?.observe(document.body, { childList: true, subtree: true });
    return () => { added?.disconnect(); sizes?.disconnect(); };
  }, []);
  return height;
}

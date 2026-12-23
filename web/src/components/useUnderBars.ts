import { useEffect, useState } from "react";

/**
 * The height of the bars kept at the top as the page scrolls (the top bar, the open records), so a panel
 * sticks under them. The open records bar comes and goes (the first record opened, the last closed): watched for.
 */
export function useUnderBars(): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    let bars: HTMLElement[] = [];
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => { measure(); });
    function measure() { setHeight(bars.reduce((sum, b) => sum + b.offsetHeight, 0)); }
    const find = () => {
      const now = [".topbar", ".open-tabs"].flatMap((s) => document.querySelector<HTMLElement>(s) ?? []);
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

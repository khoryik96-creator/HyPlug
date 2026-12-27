import { type ReactNode, useEffect, useRef } from "react";

/** What a row's action or the bar of those chosen opens at the top of the page: brought into view, as either may be far down a long list. */
export function BroughtIntoView({ children }: { children: ReactNode }) {
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = top.current, at = el?.getBoundingClientRect().top ?? 0;
    if (el && (at < 120 || at > window.innerHeight / 2) && typeof el.scrollIntoView === "function") el.scrollIntoView();
  }, []);
  return <div ref={top} className="chosen-form">{children}</div>;
}

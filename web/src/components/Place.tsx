import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/** Where a part shows one of its buttons: an element of the page around it, null while that is not there yet; without one it stays with the part. */
export type Place = HTMLElement | null | undefined;

export function InPlace({ at, children }: { at?: Place; children: ReactNode }) {
  if (at === undefined) return children;
  return at && createPortal(children, at);
}

/**
 * What a button elsewhere on the card opened. It takes the focus, so the next Tab goes into it and not
 * through the buttons between; the box itself, not its first field, so a phone opens no keyboard.
 */
export function Opened({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    el?.focus({ preventScroll: true });
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" }); // clear of the top bar (.opened); jsdom has none
  }, []);
  return <div ref={box} className="opened" tabIndex={-1}>{children}</div>;
}

/** An empty place as big as an icon button: the icons beside it stay where they are while this one loads or its form is open. */
export const IconPlace = () => <span className="icon-place" aria-hidden="true" />;

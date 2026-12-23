// Done from the keyboard: the row goes, and its button with it, so the focus
// moves on to the next row's Done (or, with none left, to what is given).
// A press with the mouse leaves the focus alone.
import { type KeyboardEvent, type RefObject, useEffect, useRef } from "react";

/** Enter held down presses a button again and again, and the focus goes on to the next row's: one press is one row. */
export const pressOnce = (e: KeyboardEvent) => { if (e.repeat && e.key === "Enter") e.preventDefault(); };

/** Returns what to call with the row's place in the list when its Done was pressed from the keyboard. */
export function useNextDone(list: RefObject<HTMLElement | null>, settled: boolean, rows: unknown, orElse?: RefObject<HTMLElement | null>) {
  const from = useRef<number | null>(null);
  useEffect(() => {
    if (from.current === null || !settled) return; // its buttons are off until the list is read again and has settled
    const buttons = list.current?.querySelectorAll<HTMLElement>(".td-finish") ?? [];
    const next = buttons[Math.min(from.current, buttons.length - 1)] ?? orElse?.current;
    from.current = null;
    if (!document.activeElement || document.activeElement === document.body) next?.focus();
  }, [settled, rows, list, orElse]);
  return (index: number) => { from.current = index; };
}

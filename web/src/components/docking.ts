// Mail and the calendar each open as a full page or docked beside another
// page, and switch either way: the dock's "Open full" goes to the full page,
// and the full page's "Dock" asks the app's shell (App.tsx), which holds the
// dock, to dock it and go back to the page before.
import { useEffect, useRef } from "react";

export type DockKind = "mail" | "calendar";
const EVENT = "hyplug:dock";

/** The full page's Dock button: docked beside the page before. */
export function askDock(kind: DockKind) {
  window.dispatchEvent(new CustomEvent<DockKind>(EVENT, { detail: kind }));
}

/** The shell docks what a full page asks to be docked. */
export function useDockAsks(dock: (kind: DockKind) => void) {
  const latest = useRef(dock);
  useEffect(() => { latest.current = dock; });
  useEffect(() => {
    const ask = (event: Event) => { if (event instanceof CustomEvent) latest.current(event.detail as DockKind); };
    window.addEventListener(EVENT, ask);
    return () => { window.removeEventListener(EVENT, ask); };
  }, []);
}

/** The full mail or calendar page: never the page to go back to when it is docked. */
export const isFullDockPage = (hash: string) => /^#\/(outlook|calendar)(?:[/?]|$)/.test(hash);

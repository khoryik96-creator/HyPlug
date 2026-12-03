// The top bar's icons (Outlook, the docks, Calendar, the bell, the menu)
// light up for a few seconds when clicked, so the eye finds what was just
// pressed while a dock opens at the side or the inbox refreshes.
import type { MouseEvent } from "react";

/** How long an icon stays lit after a click (ms); the same as its animation in styles.css. */
export const GLOW_MS = 2500;
const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();

/** The icons' container's onClickCapture: lights the icon clicked (not an item in a list it opened). */
export function glowClicked(event: MouseEvent<HTMLElement>) {
  const icon = event.target instanceof Element ? event.target.closest(".topbar-shortcut") : null;
  if (!(icon instanceof HTMLElement) || !event.currentTarget.contains(icon)) return;
  clearTimeout(timers.get(icon));
  icon.removeAttribute("data-glow");
  icon.getBoundingClientRect(); // laid out without it: a second click starts the glow again from the start
  icon.setAttribute("data-glow", "");
  timers.set(icon, setTimeout(() => { icon.removeAttribute("data-glow"); timers.delete(icon); }, GLOW_MS));
}

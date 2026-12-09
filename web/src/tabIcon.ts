// The browser tab's icon shows how the bell's CV imports are going,
// as the tab's title counts them: a turning orange ring while one is
// importing, a green check when some were imported and a red "!" when one
// failed (not yet looked at in the bell), else HyPlug's own icon. Importing
// wins over failed, failed over done; the colours are the bell's. Fed by
// setTitleCounts (pageTitle.ts), so the bell needs to know nothing about it.
// The icons are SVG, as favicon.svg is: drawn on a 64-unit grid with strokes
// thick enough to stay sharp at 16 px, on light and dark tab strips alike.
import type { TitleCounts } from "./pageTitle";

export type TabIconState = "normal" | "importing" | "done" | "failed";

/** Frames in one turn of the ring, and how fast they change (10 a second: one turn in 1.2 s). */
export const FRAMES = 12;
export const FRAME_MS = 100;
/** Frames a step moves in a background tab, a quarter turn: the browser runs the timer about once a second
 * there (after some minutes hidden, about once a minute), and 30° a second hardly reads as turning. */
export const HIDDEN_STEP = 3;

/** Which icon the counts call for: importing, else failed, else done, else HyPlug's own. */
export function tabIconState(c: TitleCounts): TabIconState {
  if (c.importing > 0) return "importing";
  if (c.failed > 0) return "failed";
  if (c.done > 0) return "done";
  return "normal";
}

const svg = (body: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`)}`;

const RING = 2 * Math.PI * 25;

/** The importing ring turned to frame n of FRAMES: a faint track and a bright arc on it. */
export function importingIcon(n: number): string {
  const turn = String(((n % FRAMES) * 360) / FRAMES - 90);
  return svg(`<circle cx="32" cy="32" r="25" fill="none" stroke="#f59e0b" stroke-opacity=".3" stroke-width="10"/>`
    + `<circle cx="32" cy="32" r="25" fill="none" stroke="#f59e0b" stroke-width="10" stroke-linecap="round"`
    + ` stroke-dasharray="${(RING * 0.32).toFixed(1)} ${RING.toFixed(1)}" transform="rotate(${turn} 32 32)"/>`);
}

/** Imported and not yet looked at: a green disc with a white check. */
export const DONE_ICON = svg(`<circle cx="32" cy="32" r="31" fill="#16a34a"/>`
  + `<path d="M17 33.5 28 44 47 22" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`);

/** One failed and not yet looked at: a red disc with a white "!". */
export const FAILED_ICON = svg(`<circle cx="32" cy="32" r="31" fill="#dc2626"/>`
  + `<rect x="27.5" y="12" width="9" height="27" rx="4.5" fill="#fff"/><circle cx="32" cy="49" r="5" fill="#fff"/>`);

const reducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let shown: TabIconState = "normal";
let timer: ReturnType<typeof setInterval> | undefined;
let original: { link: HTMLLinkElement; href: string } | undefined;

/** The page's own icon link (index.html's, made if there is none), remembering its address to put back. */
function iconLink(): HTMLLinkElement {
  if (original?.link.isConnected) return original.link;
  let link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/svg+xml";
    link.setAttribute("href", "/favicon.svg");
    document.head.appendChild(link);
  }
  original = { link, href: link.getAttribute("href") ?? "/favicon.svg" };
  return link;
}

const show = (href: string) => { iconLink().setAttribute("href", href); };

function stopTurning() {
  if (timer !== undefined) clearInterval(timer);
  timer = undefined;
}

/** Shows the icon the counts call for; the ring turns only while one is importing (and stands still for reduced motion). */
export function setTabIcon(c: TitleCounts) {
  const next = tabIconState(c);
  if (next === shown) return;
  shown = next;
  stopTurning();
  if (next === "normal") {
    if (original) original.link.setAttribute("href", original.href);
    return;
  }
  if (next !== "importing") {
    show(next === "failed" ? FAILED_ICON : DONE_ICON);
    return;
  }
  let frame = 0;
  show(importingIcon(frame));
  if (reducedMotion()) return;
  timer = setInterval(() => {
    // Reduced motion turned on while importing: the ring stands still from here.
    if (reducedMotion()) { stopTurning(); return; }
    frame = (frame + (document.hidden ? HIDDEN_STEP : 1)) % FRAMES;
    show(importingIcon(frame));
  }, FRAME_MS);
}

/** Whether the ring is turning now (for tests). */
export const tabIconTurning = () => timer !== undefined;

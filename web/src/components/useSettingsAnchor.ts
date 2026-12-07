import { useCallback, useEffect, type RefObject } from "react";

function settingsAnchor() {
  return window.location.hash.split("#")[2];
}

/** A heading as a link's anchor: "Screening call" → "screening-call" (1.143.0). */
export function settingSlug(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const HEADINGS = "h2, h3, h4, h5, summary, legend";

/**
 * The part of the settings page an anchor names: the element with that id,
 * else the heading that reads the same ("Withdrew consent (3)" for
 * withdrew-consent), so a heading needs no id to be found.
 */
export function findSetting(id: string, root: ParentNode = document): HTMLElement | null {
  const byId = document.getElementById(id);
  if (byId && (root === document || (root as Node).contains(byId))) return byId;
  const headings = Array.from(root.querySelectorAll<HTMLElement>(HEADINGS));
  return headings.find((h) => settingSlug(h.textContent) === id)
    ?? headings.find((h) => settingSlug(h.textContent).startsWith(`${id}-`))
    ?? null;
}

function revealSetting(element: HTMLElement) {
  // Open every fold it is in (a dropdown's editor sits inside "Dropdowns").
  for (let fold = element.parentElement?.closest("details"); fold; fold = fold.parentElement?.closest("details")) fold.open = true;
  if (element instanceof HTMLDetailsElement) element.open = true;
  if (element.tabIndex < 0 && !element.hasAttribute("tabindex")) element.tabIndex = -1; // a heading takes focus, for the keyboard
  element.focus({ preventScroll: true });
  if (typeof element.scrollIntoView === "function") element.scrollIntoView({ block: "start" });
  element.classList.remove("setting-found");
  element.getBoundingClientRect(); // the glow starts again when the same part is found twice
  element.classList.add("setting-found");
  window.setTimeout(() => { element.classList.remove("setting-found"); }, 2500);
}

/** Shows the part the address names, if it is on the page; says whether it was. */
export function focusCurrentSetting(root: ParentNode = document): boolean {
  const id = settingsAnchor();
  const element = id && findSetting(id, root);
  if (element) revealSetting(element);
  return Boolean(element);
}

/** Scroll when the target mounts, including settings that wait for a query. */
export function useSettingsAnchor(id?: string) {
  const selected = Boolean(id && settingsAnchor() === id);
  return useCallback((element: HTMLElement | null) => {
    if (!selected || !element) return;
    revealSetting(element);
  }, [selected]);
}

/**
 * Shows the part the address names once the page has drawn it: right away, or
 * when it appears (most pages load their settings first), for up to 10 seconds.
 * After a search result is chosen, the new page is waited for, so a heading of
 * the same name on the page being left is never the one shown.
 */
export function useRevealSetting(body: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let watch: MutationObserver | undefined;
    let giveUp: number | undefined;
    let start: number | undefined;
    const stop = () => { watch?.disconnect(); window.clearTimeout(giveUp); };
    const look = () => {
      stop();
      const root = body.current;
      if (!root || !settingsAnchor() || focusCurrentSetting(root)) return;
      const seen = new MutationObserver(() => { if (focusCurrentSetting(root)) stop(); });
      watch = seen;
      seen.observe(root, { childList: true, subtree: true });
      giveUp = window.setTimeout(stop, 10_000);
    };
    const navigated = () => { window.clearTimeout(start); stop(); start = window.setTimeout(look, 50); };
    look();
    window.addEventListener("hashchange", navigated);
    return () => { stop(); window.clearTimeout(start); window.removeEventListener("hashchange", navigated); };
  }, [body]);
}

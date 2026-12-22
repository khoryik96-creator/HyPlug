// A page holding work that cannot be redone (a call being recorded, read or
// sorted, words being read, a recorded call not saved yet, or what was typed
// into one of its forms and not saved: typedHold.ts, 1.125.0) is kept,
// hidden, when you go to another page of HyPlug: the work goes on, and the
// page is as you left it when you come back (its record's tab goes back to
// it, marked red meanwhile). Work that finishes while you are elsewhere keeps
// the page until you have looked at it (its tab turns green). Closing that
// tab asks first. Leaving HyPlug itself (closing the browser tab) still
// asks, as before. Work that can be started again (Find HR reading LinkedIn)
// holds its page "busy": its tab is orange meanwhile, not red, and closing it
// stops the work (1.204.0). A call page whose call is saved is given up at once
// (giveUpPage, 1.253.14): never kept behind, green, to be found emptied.
import { createContext, useContext, useEffect, useId, useSyncExternalStore } from "react";

/** live: work that cannot be redone (a call recorded, words typed): red. busy: work that can be started again (Find HR): orange. */
export type HoldTone = "live" | "busy";
/** A page kept: its key (the address it is at), what it is doing (said on its tab), its tone, and done once its work finished unseen. */
export type KeptPage = { key: string; why: string; done: boolean; tone: HoldTone };
type Hold = { why: string; tone: HoldTone };

const holds = new Map<string, Map<string, Hold>>(); // page → holder → what it is doing
const finished = new Map<string, HoldTone>(); // its work finished while it was hidden: kept until looked at
const owed = new Set<string>(); // live work finished there, hidden, while other work went on: not to be lost with it
const over = new Set<string>(); // its call saved: nothing on it keeps it any more, until it is closed
let shown = ""; // the page on screen
let kept: KeptPage[] = [];
const listeners = new Set<() => void>();

/** What a page whose work finished unseen says on its tab. */
export const FINISHED = "Finished: open it to check and save";
/** What a page whose busy work (Find HR) finished unseen says on its tab: nothing to save. */
export const FINISHED_BUSY = "Finished: open it to see what it found";

function changed() {
  const working = [...holds].map(([key, by]) => {
    const all = [...by.values()];
    const top = all.filter((h) => h.tone === "live").at(-1) ?? all.at(-1); // work that cannot be redone says so first
    return { key, why: top?.why ?? "", done: false, tone: top?.tone ?? "live" };
  });
  const done = [...finished].filter(([k]) => !holds.has(k)).map(([key, tone]) => ({ key, why: tone === "busy" ? FINISHED_BUSY : FINISHED, done: true, tone }));
  kept = [...working, ...done];
  for (const l of listeners) l();
}

/** A part of the page at key holds it, for why (live: red on its tab; busy: orange). */
export function holdPage(key: string, holder: string, why: string, tone: HoldTone = "live") {
  if (over.has(key)) return;
  const by = holds.get(key) ?? new Map<string, Hold>();
  const had = by.get(holder);
  if (had?.why === why && had.tone === tone) return;
  by.set(holder, { why, tone });
  holds.set(key, by);
  finished.delete(key);
  changed();
}

/** That part lets go: a page shown is no longer kept; one hidden is kept until looked at. */
export function releasePage(key: string, holder: string) {
  const by = holds.get(key);
  const had = by?.get(holder);
  if (!by || !had) return; // given up already (its tab closed)
  by.delete(holder);
  if (by.size === 0) {
    holds.delete(key);
    if (key !== shown) finished.set(key, had.tone === "live" || owed.has(key) ? "live" : "busy");
    owed.delete(key);
  } else if (had.tone === "live" && key !== shown) owed.add(key);
  changed();
}

/** That part lets go quietly: its work was not finished but given up (a form
 *  closed or saved), so a hidden page is not kept to be looked at. */
export function letGoPage(key: string, holder: string) {
  const by = holds.get(key);
  if (!by?.delete(holder)) return;
  if (by.size === 0) {
    holds.delete(key);
    if (owed.delete(key) && key !== shown) finished.set(key, "live"); // live work finished there meanwhile: still kept
  }
  changed();
}

/** The work the page at key was open for is saved (a call): it is kept no more, for anything
 *  on it, and closes on going elsewhere, or now when hidden. For a page still open only. */
export function giveUpPage(key: string) {
  over.add(key);
  holds.delete(key);
  finished.delete(key);
  owed.delete(key);
  changed();
}

/** The page at key closed: opened again, it is a new one, kept for its work as any is. */
export function pageClosed(key: string) { over.delete(key); }

/** The page on screen now: once looked at, a finished page is kept no longer. */
export function showPage(key: string) {
  shown = key;
  owed.delete(key);
  if (finished.delete(key)) changed();
}

const dropped = new Map<string, Set<() => void>>(); // page → told when it is given up

/** Tells give when the page at key is given up (its tab closed, losing its work): what it
 *  keeps of that work elsewhere (a call page's draft) goes too. Returns the way to stop. */
export function whenDropped(key: string, give: () => void): () => void {
  const told = dropped.get(key) ?? new Set<() => void>();
  told.add(give);
  dropped.set(key, told);
  return () => { told.delete(give); if (told.size === 0) dropped.delete(key); };
}

/** The pages given up (their record's tab closed): unmounted, their work stopped. */
export function dropPages(keys: string[]) {
  let any = false;
  for (const k of keys) {
    for (const give of [...(dropped.get(k) ?? [])]) give();
    owed.delete(k);
    if (holds.delete(k)) any = true;
    if (finished.delete(k)) any = true;
  }
  if (any) changed();
}

/** Signing out or in: no page is kept for whoever signs in next (their work stops). */
export function forgetPages() {
  holds.clear();
  finished.clear();
  owed.clear();
  over.clear();
  shown = "";
  changed();
}

const listen = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The pages kept, working ones first. */
export function useKeptPages(): KeptPage[] {
  return useSyncExternalStore(listen, () => kept);
}

/** The page a component is on (App gives every page one): its key, and whether it is hidden (kept behind another). */
export const PageContext = createContext<{ key: string; hidden: boolean } | null>(null);

/** Whether this page is kept behind the one shown (draw nothing outside it, such as a dock). */
export function usePageHidden(): boolean {
  return useContext(PageContext)?.hidden ?? false;
}

/** Whether pages are kept here (inside App); outside it, leaving loses the work. */
export function usePageKept(): boolean {
  return useContext(PageContext) !== null;
}

/** Whether something on this page holds it for one of these reasons now (words still being read). */
export function usePageHeldFor(whys: readonly string[]): boolean {
  const key = useContext(PageContext)?.key;
  return useSyncExternalStore(listen, () => key !== undefined && [...(holds.get(key)?.values() ?? [])].some((h) => whys.includes(h.why)));
}

/** Keeps this page, hidden, when you go elsewhere, while why is set (tone: see HoldTone).
 *  The function returned lets go at once and quietly: the work is saved, nothing to come back for. */
export function useHoldPage(why: string | null, tone: HoldTone = "live"): () => void {
  const page = useContext(PageContext);
  const holder = useId();
  const key = page?.key;
  useEffect(() => {
    if (key === undefined || !why) return undefined;
    holdPage(key, holder, why, tone);
    return () => { releasePage(key, holder); };
  }, [key, holder, why, tone]);
  return () => { if (key !== undefined) letGoPage(key, holder); };
}

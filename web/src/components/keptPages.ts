// A page holding work that cannot be redone (a call being recorded, read or
// sorted, words being read, a recorded call not saved yet, or what was typed
// into one of its forms and not saved: typedHold.ts, 1.125.0) is kept,
// hidden, when you go to another page of HyPlug: the work goes on, and the
// page is as you left it when you come back (its record's tab goes back to
// it, marked red meanwhile). Work that finishes while you are elsewhere keeps
// the page until you have looked at it (its tab turns green). Closing that
// tab asks first. Leaving HyPlug itself (closing the browser tab) still
// asks, as before.
import { createContext, useContext, useEffect, useId, useSyncExternalStore } from "react";

/** A page kept: its key (the address it is at), what it is doing (said on its tab), and done once its work finished unseen. */
export type KeptPage = { key: string; why: string; done: boolean };

const holds = new Map<string, Map<string, string>>(); // page → holder → why
const finished = new Set<string>(); // its work finished while it was hidden: kept until looked at
let shown = ""; // the page on screen
let kept: KeptPage[] = [];
const listeners = new Set<() => void>();

/** What a page whose work finished unseen says on its tab. */
export const FINISHED = "Finished: open it to check and save";

function changed() {
  const working = [...holds].map(([key, by]) => ({ key, why: [...by.values()].at(-1) ?? "", done: false }));
  kept = [...working, ...[...finished].filter((k) => !holds.has(k)).map((key) => ({ key, why: FINISHED, done: true }))];
  for (const l of listeners) l();
}

/** A part of the page at key holds it, for why. */
export function holdPage(key: string, holder: string, why: string) {
  const by = holds.get(key) ?? new Map<string, string>();
  if (by.get(holder) === why) return;
  by.set(holder, why);
  holds.set(key, by);
  finished.delete(key);
  changed();
}

/** That part lets go: a page shown is no longer kept; one hidden is kept until looked at. */
export function releasePage(key: string, holder: string) {
  const by = holds.get(key);
  if (!by?.delete(holder)) return; // given up already (its tab closed)
  if (by.size === 0) {
    holds.delete(key);
    if (key !== shown) finished.add(key);
  }
  changed();
}

/** That part lets go quietly: its work was not finished but given up (a form
 *  closed or saved), so a hidden page is not kept to be looked at. */
export function letGoPage(key: string, holder: string) {
  const by = holds.get(key);
  if (!by?.delete(holder)) return;
  if (by.size === 0) holds.delete(key);
  changed();
}

/** The page on screen now: once looked at, a finished page is kept no longer. */
export function showPage(key: string) {
  shown = key;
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
    if (holds.delete(k)) any = true;
    if (finished.delete(k)) any = true;
  }
  if (any) changed();
}

/** Signing out or in: no page is kept for whoever signs in next (their work stops). */
export function forgetPages() {
  holds.clear();
  finished.clear();
  shown = "";
  changed();
}

/** The pages kept, working ones first. */
export function useKeptPages(): KeptPage[] {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => kept);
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

/** Keeps this page, hidden, when you go elsewhere, while why is set. */
export function useHoldPage(why: string | null) {
  const page = useContext(PageContext);
  const holder = useId();
  const key = page?.key;
  useEffect(() => {
    if (key === undefined || !why) return undefined;
    holdPage(key, holder, why);
    return () => { releasePage(key, holder); };
  }, [key, holder, why]);
}

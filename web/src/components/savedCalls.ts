// A call just saved (1.253.18): the line its candidate's or contact's profile
// shows ("Update call saved"), until the person goes to another page, and the
// places in the browser's history its page was opened at, so neither Back nor
// docking the mail or calendar ever opens an empty call form in place of one
// already saved. The line is in memory only; the places are kept in this
// browser tab (ids only), as the history they are for outlives a reload.
import { useEffect, useSyncExternalStore } from "react";

const lines = new Map<string, string>(); // a record's page → what was saved on it
const listeners = new Set<() => void>();
const changed = () => { for (const l of listeners) l(); };

/** Says on the record's page (now, or when next opened) that a call was saved. */
export function sayCallSaved(record: string, line: string) {
  lines.set(record, line);
  changed();
}

/** What was just saved on a record's page (null: nothing), gone once the person leaves it. */
export function useCallSavedLine(record: string): string | null {
  useEffect(() => () => {
    if (window.location.hash.split("?")[0] !== record && lines.delete(record)) changed();
  }, [record]);
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => lines.get(record) ?? null);
}

/** Signing out or in: nothing is said to whoever signs in next. */
export function forgetSavedCalls() {
  lines.clear();
  opened.clear();
  changed();
}

// The call pages' places in the browser's history, numbered as they are opened (kept in each place's own
// state). A call saved from a page closes every place that page was opened at till then, whichever form
// or visit wrote it; opened again for another call, it is a new place.
const COUNT = "hiringplug.callPlaces"; // how many were numbered
const SAVED = "hiringplug.callSaved:"; // a call page → { upTo, record }: its places till then lead to that record
const opened = new Map<string, number>(); // a call page → the place it was last opened at
let places = 0;
const pageOf = (address: string) => address.split("?")[0] ?? "";

function nextPlace(): number {
  try { places = Math.max(places, Number(sessionStorage.getItem(COUNT)) || 0); } catch { /* storage blocked: counted in memory */ }
  places += 1;
  try { sessionStorage.setItem(COUNT, String(places)); } catch { /* storage blocked or full */ }
  return places;
}

function savedOn(address: string): { upTo: number; record: string } | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(SAVED + pageOf(address)) ?? "null") as { upTo?: unknown; record?: unknown } | null;
    return s && typeof s.upTo === "number" && typeof s.record === "string" ? { upTo: s.upTo, record: s.record } : null;
  } catch { return null; }
}

/** A call page on screen: its place in the browser's history (null: elsewhere by now), and the record's
 *  page to go to instead when the call written there is saved already (Back came to it). */
export function atCallPage(address: string): { place: number; saved: string | null } | null {
  if (pageOf(window.location.hash) !== pageOf(address)) return null;
  const state = window.history.state as { callPlace?: number } | null;
  const place = state?.callPlace ?? nextPlace();
  if (state?.callPlace === undefined) window.history.replaceState({ ...state, callPlace: place }, "");
  const s = savedOn(address);
  if (s && place <= s.upTo) return { place, saved: s.record };
  opened.set(pageOf(address), place);
  return { place, saved: null };
}

/** The call written at a page, up to that place, is saved on the record. */
export function callPageSaved(address: string, place: number, record: string) {
  const upTo = Math.max(place, savedOn(address)?.upTo ?? 0);
  try { sessionStorage.setItem(SAVED + pageOf(address), JSON.stringify({ upTo, record })); } catch { /* storage blocked or full: Back opens a new form */ }
}

/** Where to go for an address remembered earlier: itself, or the record's page once the call written there is saved. */
export function insteadOfSaved(address: string): string {
  const s = savedOn(address);
  return s && s.upTo >= (opened.get(pageOf(address)) ?? 0) ? s.record : address;
}

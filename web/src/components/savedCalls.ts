// A call just saved (1.253.14): the line its candidate's or contact's profile
// shows ("Update call saved"), until the person goes to another page, and the
// places in the browser's history that call was written at, so Back never
// opens an empty call form in place of one already saved. The line is in
// memory only; the places are kept in this browser tab (ids only), as the
// history they are for outlives a reload.
import { useEffect, useSyncExternalStore } from "react";

const lines = new Map<string, string>(); // a record's page → what was saved on it
const FORM = "hiringplug.callSaved."; // a call form → the record's page its call was saved to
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
  changed();
}

let forms = 0;
/** A name for a call form, never one used before a reload of the page (the history outlives it). */
export const newCallForm = () => `${String(Date.now())}.${String(forms++)}`;

/** Where a call form's call was saved. */
export function callFormSaved(form: string, record: string) {
  try { sessionStorage.setItem(FORM + form, record); } catch { /* storage blocked or full: Back opens a new form */ }
}
const savedAt = (form: string) => { try { return sessionStorage.getItem(FORM + form); } catch { return null; } };

/** Marks this place in the browser's history as a call form's. A call already saved was written here
 *  (Back came to it): the page it was saved to is returned, to go to instead of an empty call. */
export function atCallForm(form: string): string | null {
  const state = window.history.state as { callForm?: string } | null;
  const saved = state?.callForm === undefined ? null : savedAt(state.callForm);
  if (saved !== null) return saved;
  window.history.replaceState({ ...state, callForm: form }, "");
  return null;
}

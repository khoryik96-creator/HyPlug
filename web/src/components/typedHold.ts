// What was typed into a page's form and not saved keeps the page (1.125.0):
// an update call, a reference check, a new contact or company, a job being
// edited. Going to another page or record tab keeps it, hidden, as it was
// left; its record's tab is marked and goes back to it, and closing that tab
// asks first. Saving the form (unless the save is refused), closing or
// emptying it lets the page go, on it or away from it; the form's own save
// still going when you leave is waited for (not other saves going on in the
// app, an assistant's answer say). Dictated words count as typing; search
// boxes and search forms do not.
import { type MutationCache, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useEffect, useId, useRef } from "react";

import { holdPage, letGoPage } from "./keptPages";

/** What a page kept for its typing says on its record's tab. */
export const TYPED = "What you typed is not saved yet";

/** Words put into a box without typing (dictated): dispatched on the box, kept as typing is. */
export const TYPED_EVENT = "hyplug-typed";

/** The form a typing event is in, when it is one whose typing is kept. */
export function typedForm(e: Event): HTMLFormElement | null {
  const field = e.target as HTMLInputElement | null;
  const form = field?.closest("form") ?? null;
  if (!form || field?.type === "search" || form.getAttribute("role") === "search") return null;
  return form;
}

/** A save (a mutation), going on or done. */
type Save = ReturnType<MutationCache["getAll"]>[number];
/** The saves Save started in a form (null: typed in since, or not pressed). */
type Saves = readonly Save[] | null;

/** Whether a form still holds typing not saved: there, not saved (its own save still
 *  going is waited for; one refused is kept, as is one that says so in it), not emptied. */
export function stillTyped(form: HTMLFormElement, saves: Saves): boolean {
  if (!form.isConnected) return false; // closed, or saved and gone
  if (saves) {
    return saves.some((m) => m.state.status === "pending" || m.state.status === "error")
      || form.querySelector('[role="alert"], .error') !== null; // saved, unless the save was refused
  }
  return [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLElement>(
    'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="search"]), textarea, [contenteditable="true"]',
  )].some((el) => ("value" in el ? el.value : el.textContent).trim() !== ""); // emptied: nothing to keep
}

/** Keeps the page at key while a form in slot holds typing not saved. */
export function useTypedHold(slot: RefObject<HTMLElement | null>, key: string, hidden: boolean) {
  const holder = useId();
  const client = useQueryClient();
  const forms = useRef(new Map<HTMLFormElement, Saves>()); // each form typed in: the saves Save started since
  const recheck = useRef<() => void>(() => undefined);
  useEffect(() => {
    const el = slot.current;
    if (!el) return undefined;
    const typed = forms.current;
    const cache = client.getMutationCache();
    const going = () => cache.getAll().filter((m) => m.state.status === "pending");
    // Held while a form holds typing not saved; let go once each is saved, closed or emptied.
    const check = () => {
      let held = false;
      for (const [form, saves] of typed) {
        if (!form.isConnected) typed.delete(form);
        else if (stillTyped(form, saves)) held = true;
      }
      if (held) holdPage(key, holder, TYPED);
      else letGoPage(key, holder);
    };
    recheck.current = check;
    // Heard after React has taken the keystroke (on the document, as it bubbles up):
    // keeping the page redraws it at once, which would otherwise put back the box's old value.
    const onInput = (e: Event) => {
      if (!el.contains(e.target as Node)) return;
      const form = typedForm(e);
      if (!form) return;
      typed.set(form, null);
      check(); // kept, unless that emptied it
    };
    // Save pressed: kept until it is known to have gone through (the form gone, its own
    // save done, no refusal in it), so a refused save loses nothing. Its own save is the
    // one its Save started: those going on just before (heard first, as the press comes
    // down) are others'. Checked once React has drawn what pressing it did.
    let before = new Set<Save>();
    const onSubmitting = (e: Event) => {
      if (el.contains(e.target as Node)) before = new Set(going());
    };
    const onSubmit = (e: Event) => {
      if (!el.contains(e.target as Node)) return;
      const form = e.target as HTMLFormElement;
      if (!typed.has(form)) return;
      typed.set(form, going().filter((m) => !before.has(m)));
      queueMicrotask(check);
    };
    // A form's own save done (gone through, or refused): checked again.
    const done = cache.subscribe(({ type, mutation }) => {
      if (type !== "updated" || mutation.state.status === "pending") return;
      if ([...typed.values()].some((saves) => saves?.includes(mutation as Save))) queueMicrotask(check);
    });
    // A form closed, or a refusal drawn in it or taken away: checked again.
    const drawn = new MutationObserver(() => { if (typed.size > 0) check(); });
    drawn.observe(el, { childList: true, subtree: true });
    document.addEventListener("input", onInput);
    document.addEventListener("change", onInput);
    document.addEventListener(TYPED_EVENT, onInput);
    document.addEventListener("submit", onSubmitting, true);
    document.addEventListener("submit", onSubmit);
    return () => {
      done();
      drawn.disconnect();
      document.removeEventListener("input", onInput);
      document.removeEventListener("change", onInput);
      document.removeEventListener(TYPED_EVENT, onInput);
      document.removeEventListener("submit", onSubmitting, true);
      document.removeEventListener("submit", onSubmit);
      typed.clear();
      recheck.current = () => undefined;
      letGoPage(key, holder); // the page gone (its tab closed, signed out)
    };
  }, [slot, key, holder, client]);
  // Each time it goes out of sight or comes back.
  useEffect(() => { recheck.current(); }, [hidden]);
}

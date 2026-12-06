// What was typed into a page's form and not saved keeps the page (1.125.0):
// an update call, a reference check, a new contact or company, a job being
// edited. Going to another page or record tab keeps it, hidden, as it was
// left; its record's tab is marked and goes back to it, and closing that tab
// asks first. Saving the form (unless the save is refused), closing or
// emptying it lets the page go, on it or away from it; a save still going
// when you leave is waited for. Dictated words count as typing; search boxes
// and search forms do not.
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useEffect, useId, useRef } from "react";

import { holdPage, letGoPage } from "./keptPages";

/** What a page kept for its typing says on its record's tab. */
export const TYPED = "What you typed is not saved yet";

/** Words put into a box without typing (dictated): dispatched on the box, kept as typing is. */
export const TYPED_EVENT = "hyplug-typed";

/** The form a typing event is in, when it is one whose typing is kept. */
function typedForm(e: Event): HTMLFormElement | null {
  const field = e.target as HTMLInputElement | null;
  const form = field?.closest("form") ?? null;
  if (!form || field?.type === "search" || form.getAttribute("role") === "search") return null;
  return form;
}

/** Whether a form still holds typing not saved: there, not saved (a save still going
 *  is waited for; one refused says so in it), not emptied. */
function stillTyped(form: HTMLFormElement, submitted: boolean, saving: boolean): boolean {
  if (!form.isConnected) return false; // closed, or saved and gone
  if (submitted) return saving || form.querySelector('[role="alert"], .error') !== null; // saved, unless the save was refused
  return [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLElement>(
    'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="search"]), textarea, [contenteditable="true"]',
  )].some((el) => ("value" in el ? el.value : el.textContent).trim() !== ""); // emptied: nothing to keep
}

/** Keeps the page at key while a form in slot holds typing not saved. */
export function useTypedHold(slot: RefObject<HTMLElement | null>, key: string, hidden: boolean) {
  const holder = useId();
  const client = useQueryClient();
  const settled = useIsMutating() === 0; // saves going on: each form saved is decided once they are done
  const forms = useRef(new Map<HTMLFormElement, boolean>()); // each form typed in: whether Save was pressed since
  const recheck = useRef<() => void>(() => undefined);
  useEffect(() => {
    const el = slot.current;
    if (!el) return undefined;
    const typed = forms.current;
    // Held while a form holds typing not saved; let go once each is saved, closed or emptied.
    const check = () => {
      const saving = client.isMutating() > 0;
      let held = false;
      for (const [form, submitted] of typed) {
        if (!form.isConnected) typed.delete(form);
        else if (stillTyped(form, submitted, saving)) held = true;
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
      typed.set(form, false);
      check(); // kept, unless that emptied it
    };
    // Save pressed: kept until it is known to have gone through (the form gone, or no
    // refusal in it once the save is done), so a refused save loses nothing. Checked
    // once React has drawn what pressing it did (the save started, or why not).
    const onSubmit = (e: Event) => {
      if (!el.contains(e.target as Node)) return;
      const form = e.target as HTMLFormElement;
      if (!typed.has(form)) return;
      typed.set(form, true);
      queueMicrotask(check);
    };
    // A form closed, or a refusal drawn in it or taken away: checked again.
    const drawn = new MutationObserver(() => { if (typed.size > 0) check(); });
    drawn.observe(el, { childList: true, subtree: true });
    document.addEventListener("input", onInput);
    document.addEventListener("change", onInput);
    document.addEventListener(TYPED_EVENT, onInput);
    document.addEventListener("submit", onSubmit);
    return () => {
      drawn.disconnect();
      document.removeEventListener("input", onInput);
      document.removeEventListener("change", onInput);
      document.removeEventListener(TYPED_EVENT, onInput);
      document.removeEventListener("submit", onSubmit);
      typed.clear();
      recheck.current = () => undefined;
      letGoPage(key, holder); // the page gone (its tab closed, signed out)
    };
  }, [slot, key, holder, client]);
  // Each time it goes out of sight or comes back.
  useEffect(() => { recheck.current(); }, [hidden]);
  // Once the saves going on are done, and their forms have drawn how they went (a form's
  // own redraw can come after this one's): saved, or refused and kept.
  useEffect(() => {
    if (!settled) return undefined;
    const later = setTimeout(() => { recheck.current(); }, 0);
    return () => { clearTimeout(later); };
  }, [settled]);
}

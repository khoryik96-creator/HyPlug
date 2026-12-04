// What was typed into a page's form and not saved keeps the page (1.125.0):
// an update call, a reference check, a new contact or company, a job being
// edited. Going to another page or record tab keeps it, hidden, as it was
// left; its record's tab is marked and goes back to it, and closing that tab
// asks first. Saving the form (or closing it) lets the page go. Search boxes
// and search forms do not count.
import { type RefObject, useEffect, useId, useRef } from "react";

import { holdPage, letGoPage } from "./keptPages";

/** What a page kept for its typing says on its record's tab. */
export const TYPED = "What you typed is not saved yet";

/** The form a typing event is in, when it is one whose typing is kept. */
function typedForm(e: Event): HTMLFormElement | null {
  const field = e.target as HTMLInputElement | null;
  const form = field?.closest("form") ?? null;
  if (!form || field?.type === "search" || form.getAttribute("role") === "search") return null;
  return form;
}

/** Keeps the page at key while a form in slot holds typing not saved. */
export function useTypedHold(slot: RefObject<HTMLElement | null>, key: string, hidden: boolean) {
  const holder = useId();
  const forms = useRef(new Set<HTMLFormElement>());
  useEffect(() => {
    const el = slot.current;
    if (!el) return undefined;
    const typed = forms.current;
    // Heard after React has taken the keystroke (on the document, as it bubbles up):
    // keeping the page redraws it at once, which would otherwise put back the box's old value.
    const onInput = (e: Event) => {
      if (!el.contains(e.target as Node)) return;
      const form = typedForm(e);
      if (!form) return;
      typed.add(form);
      holdPage(key, holder, TYPED);
    };
    const onSubmit = (e: Event) => {
      if (!el.contains(e.target as Node)) return;
      typed.delete(e.target as HTMLFormElement);
      if (typed.size === 0) letGoPage(key, holder);
    };
    document.addEventListener("input", onInput);
    document.addEventListener("change", onInput);
    document.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("input", onInput);
      document.removeEventListener("change", onInput);
      document.removeEventListener("submit", onSubmit);
      typed.clear();
      letGoPage(key, holder); // the page gone (its tab closed, signed out)
    };
  }, [slot, key, holder]);
  // Each time it goes out of sight or comes back: forms closed meanwhile (cancelled) hold it no longer.
  useEffect(() => {
    const typed = forms.current;
    for (const f of typed) if (!f.isConnected) typed.delete(f);
    if (typed.size === 0) letGoPage(key, holder);
  }, [hidden, key, holder]);
}

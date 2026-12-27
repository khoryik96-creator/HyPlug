// Something typed into a form in one part of a page and not saved yet: known
// there, so that what would take the form away (the next person beside the
// list, another note) asks first. Going to another page keeps it as it is
// (typedHold.ts).
import { type RefObject, useCallback, useEffect, useRef } from "react";

import { stillTyped, TYPED_EVENT, typedForm } from "./typedHold";

/** What is asked before a form with something typed is closed. */
export const CLOSE_TYPED = "Close without saving what you changed?";

/**
 * Watches the forms in `area`, those that match `aside` left out. onChange is
 * told when there starts to be something typed and not saved, and when there no
 * longer is (saved, closed or emptied). The function given back says whether
 * `part` may be closed: when it holds something not saved, the person is asked,
 * and with their yes it no longer counts.
 */
export function useUnsavedInside(area: RefObject<HTMLElement | null>, aside: string, onChange: (unsaved: boolean) => void): (part: Element | null) => boolean {
  const forms = useRef(new Set<HTMLFormElement>());
  const tell = useRef(onChange);
  useEffect(() => { tell.current = onChange; });
  const said = useRef(false);
  const check = useCallback(() => {
    for (const form of forms.current) if (!stillTyped(form, null)) forms.current.delete(form);
    const now = forms.current.size > 0;
    if (now === said.current) return;
    said.current = now;
    tell.current(now);
  }, []);
  useEffect(() => {
    const drawn = new MutationObserver(check); // a form saved or closed is gone from the page
    const typed = (e: Event) => {
      const form = typedForm(e);
      if (!form || !area.current?.contains(form) || form.matches(aside)) return;
      forms.current.add(form);
      drawn.observe(area.current, { childList: true, subtree: true });
      check();
    };
    const events = ["input", "change", TYPED_EVENT];
    for (const event of events) document.addEventListener(event, typed);
    return () => {
      drawn.disconnect();
      for (const event of events) document.removeEventListener(event, typed);
    };
  }, [area, aside, check]);
  return useCallback((part) => {
    const lost = [...forms.current].filter((form) => part?.contains(form) && stillTyped(form, null));
    if (lost.length === 0) return true;
    if (!window.confirm(CLOSE_TYPED)) return false;
    for (const form of lost) forms.current.delete(form);
    check();
    return true;
  }, [check]);
}

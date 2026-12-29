// LinkedIn could not do it, or takes long: said kindly, in one place for every
// form LinkedIn fills in (Add company, Find HR, a new contact, the import box),
// with the way on: by hand, nothing typed lost. Trying again, or setting up
// the companion, comes second.
import { type RefObject, useRef } from "react";

import { askedTooOld, foundNoPage, type LinkedinWhat, type LinkedinWhy, reasonFor, whatHappened } from "./byHandWords";
import "./byHand.css";

const BOXES = "input, select, textarea";
const NOT_TYPED_IN = new Set(["search", "checkbox", "radio", "hidden", "file", "button", "submit", "range", "color"]);

/** A box of the form nothing is in yet (a search box is no field of the record). */
const isEmpty = (el: Element): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement => {
  if (el instanceof HTMLInputElement) return !NOT_TYPED_IN.has(el.type) && !el.disabled && !el.readOnly && el.value.trim() === "";
  return (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) && !el.disabled && el.value.trim() === "";
};

/** Marks a form's box for the company's (or the contact's) LinkedIn page: the one thing LinkedIn could not find is not asked of the person first. */
export const LINKEDIN_PAGE_BOX = { "data-linkedin-page": "" } as const;

/**
 * Puts the cursor in the form's first empty box (skip: but not in one it
 * matches). One folded away (Quick's More details) only when every box in
 * sight is filled: it is then opened. With nothing empty at all, the form's
 * own button gets the focus or, while it is not to be pressed yet, the search
 * of what is chosen from a list (the industries).
 */
export function toFirstEmptyBox(form: HTMLElement | null | undefined, skip?: string): void {
  if (!form) return;
  const empty = [...form.querySelectorAll(BOXES)].filter(isEmpty).filter((el) => !skip || !el.matches(skip));
  const box = empty.find((el) => !el.closest("details:not([open])")) ?? empty[0];
  const folded = box?.closest("details:not([open])");
  if (folded instanceof HTMLDetailsElement) folded.open = true;
  (box ?? form.querySelector<HTMLElement>("button[type=submit]:not(:disabled)") ?? [...form.querySelectorAll<HTMLElement>("input[type=search]")].at(-1))
    ?.focus({ preventScroll: false, focusVisible: true } as FocusOptions); // shown on a button too, which a mouse click would leave unmarked
}

/**
 * why: null shows nothing. error: what LinkedIn (or the companion) answered,
 * for a reason worth saying. onHand is called first, then the cursor goes to
 * the first empty box of the form around this (none in the import box, which
 * opens a form of its own). goTo: the box the cursor goes to instead, where
 * the way on is that one (pasting a page). button and way: the main button's
 * words and the sentence offering it, where the way on is another. canHand:
 * false when the person may not add one (way then says who can).
 */
export function LinkedinByHand({ what, why, error, button = "Fill it in by hand", way, goTo, onHand, canHand = true, onRetry, onStop }: {
  what: LinkedinWhat;
  why: LinkedinWhy | null;
  error?: unknown;
  button?: string;
  way?: string;
  goTo?: RefObject<HTMLInputElement | null>;
  onHand: () => void;
  canHand?: boolean;
  onRetry?: () => void;
  onStop?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  if (!why) return null;
  const said = why === "failed" && foundNoPage(error) ? "none" : why === "failed" && askedTooOld(error) ? "old" : why;
  const reason = said === "failed" ? reasonFor(error) : "";
  const lacking = said === "missing" || said === "old"; // there as the form opens: not read out as news
  const on = way ?? (said === "slow" ? "You can go on typing meanwhile: nothing you type is replaced."
    : said === "none" ? "Try another spelling, or fill it in by hand: nothing you typed is lost."
      : lacking ? "You can fill it in by hand." : "You can fill it in by hand: nothing you typed is lost.");
  return (
    <div ref={box} className="full by-hand" role={lacking ? "note" : "status"}>
      <p><strong>{whatHappened(what, said)}</strong> {on}{reason && ` ${reason}`}</p>
      <div className="by-hand-ways">
        {canHand && (
          <button type="button" className="doc-btn primary" onClick={() => {
            const form = box.current?.closest("form"); // before onHand: this goes away with it
            onHand();
            if (goTo) { goTo.current?.focus(); goTo.current?.select(); return; }
            toFirstEmptyBox(form, what === "find" || what === "people" ? "[data-linkedin-page]" : undefined);
          }}>{button}</button>
        )}
        {said === "slow" && onStop && <button type="button" className="link small" onClick={onStop}>Stop</button>}
        {said === "failed" && onRetry && <button type="button" className="link small" onClick={onRetry}>Try again</button>}
        {lacking && <a className="small" href="#/companion">{said === "missing" ? "Set up the companion" : "Update the companion"}</a>}
      </div>
    </div>
  );
}

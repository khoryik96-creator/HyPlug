// Undo and redo in the message (1.228.1): Ctrl+Z (⌘Z) steps back, Ctrl+Y or
// Ctrl+Shift+Z forward. The browser's own undo knows only typing: a table,
// a field or a banner put in, a column resized or candidates updated changed
// the message behind its back, so Ctrl+Z did nothing or undid the wrong
// thing. Here every change to the message is a step (typing a burst of words
// at a time), kept as the message was after it.
import { type RefObject, useRef } from "react";

const STEPS = 100; // kept at most
const BURST = 1000; // ms: typing within this of the last keystroke is one step

/** The message as it was at a step, with the cursor at its end. */
function showStep(el: HTMLElement, html: string) {
  el.innerHTML = html;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
}

export function useEditorHistory(box: RefObject<HTMLDivElement | null>, restored: () => void) {
  const steps = useRef<string[]>([]);
  const at = useRef(-1);
  const typedAt = useRef(0); // when the last step was typing, else 0
  const held = useRef(false); // HyPlug changing the message: its step is recorded once it is done

  /** The message as it is now, a step after the one before (typing joins the step it is part of). */
  const record = (typing = false) => {
    const html = box.current?.innerHTML;
    if (held.current || html === undefined || steps.current[at.current] === html) return;
    const now = Date.now();
    steps.current = steps.current.slice(0, at.current + 1); // a change after undoing: the steps undone go
    if (typing && typedAt.current > 0 && now - typedAt.current < BURST && at.current > 0) steps.current[at.current] = html;
    else steps.current.push(html);
    if (steps.current.length > STEPS) steps.current.shift();
    at.current = steps.current.length - 1;
    typedAt.current = typing ? now : 0;
  };
  /** The message changed not by the person (a field's value or a banner shown): the same step, as it is now. */
  const amend = () => {
    const html = box.current?.innerHTML;
    if (html !== undefined && at.current >= 0) steps.current[at.current] = html;
  };
  /**
   * A change HyPlug makes (a paste, a field, a toolbar command): the input
   * events the browser fires on the way are not steps of their own (nor
   * typing), so the change is one step, recorded after it.
   */
  const hold = (change: () => void) => {
    held.current = true;
    try { change(); } finally { held.current = false; }
    typedAt.current = 0;
  };
  /** A new message: its history starts here. */
  const reset = () => {
    steps.current = box.current ? [box.current.innerHTML] : [];
    at.current = steps.current.length - 1;
    typedAt.current = 0;
  };
  /** The message replaced (a template, a draft saved): a step Ctrl+Z goes back from, the first time the history's start. */
  const replaced = () => { if (steps.current.length === 0) reset(); else record(); };
  const go = (by: number) => {
    const el = box.current;
    const next = at.current + by;
    if (!el || next < 0 || next >= steps.current.length) return;
    at.current = next;
    typedAt.current = 0;
    showStep(el, steps.current[next] ?? "");
    restored();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "z" && !e.shiftKey) { e.preventDefault(); go(-1); }
    else if (key === "y" || (key === "z" && e.shiftKey)) { e.preventDefault(); go(1); }
  };
  return { record, amend, hold, reset, replaced, onKeyDown };
}

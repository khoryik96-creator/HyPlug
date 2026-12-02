// A box whose text may be added to from elsewhere while it is being typed in
// (a call's words sorted into it when Sort finishes, 1.105.2). A browser moves
// the cursor to the end when a box's text is replaced; here, text added after
// the cursor leaves the cursor, and the person's typing, where it was.
import { type SyntheticEvent, type TextareaHTMLAttributes, useLayoutEffect, useRef } from "react";

export function KeepCaretTextarea({ value, onValue, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string; onValue: (v: string) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<[number, number] | null>(null); // where the cursor was, as last moved or typed
  const typed = useRef(false); // the change came from typing here: the browser has put the cursor right itself
  const shown = useRef(value);
  useLayoutEffect(() => {
    const el = box.current;
    const was = shown.current;
    shown.current = value;
    if (typed.current) { typed.current = false; return; }
    const at = caret.current;
    // Added to from elsewhere while typed in: the text before the cursor is as it was, so the cursor goes back there.
    if (!el || !at || value === was || document.activeElement !== el || !value.startsWith(was.slice(0, at[1]))) return;
    el.setSelectionRange(at[0], at[1]);
  }, [value]);
  const keep = (e: SyntheticEvent<HTMLTextAreaElement>) => { caret.current = [e.currentTarget.selectionStart, e.currentTarget.selectionEnd]; };
  return (
    <textarea ref={box} {...rest} value={value} onSelect={keep} onKeyUp={keep} onClick={keep}
      onChange={(e) => { typed.current = true; caret.current = [e.target.selectionStart, e.target.selectionEnd]; onValue(e.target.value); }} />
  );
}

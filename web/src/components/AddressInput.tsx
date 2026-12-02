// To, Cc and Bcc as Outlook fills them, in every email window: typing part of
// an address or a name suggests the people you wrote to or heard from, the
// people on your appointments and your client contacts (the one typed exactly,
// then those it starts, then the rest, most used first); choosing one puts it
// in, ready for the next. Several addresses are separated by commas. A
// complete address typed is never swapped for someone else's by Enter, and
// Tab moves on to the next box as usual.
import { type InputHTMLAttributes, useId, useState } from "react";

import { completeAddress, typedAddress, useAddressSuggestions, withAddress } from "./addressSuggestions";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string; onChange: (value: string) => void;
  /** One address only (a rule's sender): choosing puts it in alone, with no comma after it. */
  single?: boolean;
};

export function AddressInput({ value, onChange, single = false, ...input }: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [moved, setMoved] = useState(false); // a suggestion was picked with the arrow keys
  const typed = single ? value.trim() : typedAddress(value);
  const already = single ? [] : value.split(/[,;\s]+/).map((a) => a.trim()).filter(Boolean);
  const items = useAddressSuggestions(typed, open, already);
  const shown = open && typed.length > 0 && items.length > 0;
  const current = Math.min(at, items.length - 1);
  const choose = (address: string) => { onChange(single ? address : withAddress(value, address)); setAt(0); setMoved(false); };
  return (
    <span className="address-input">
      <input {...input} value={value} autoComplete="off" role="combobox" aria-expanded={shown} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={shown ? `${listId}-${String(current)}` : undefined}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setAt(0); setMoved(false); }}
        onBlur={() => { setOpen(false); }}
        onKeyDown={(e) => {
          if (!shown) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setMoved(true);
            setAt((i) => (Math.min(i, items.length - 1) + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            // A whole address typed stays itself unless another was picked with the arrows.
            const pick = completeAddress(typed) && !moved ? typed : items[current]?.address;
            if (pick) choose(pick);
          } else if (e.key === "Tab") {
            setOpen(false); // Tab moves on, keeping what was typed
          } else if (e.key === "Escape") {
            e.preventDefault(); e.stopPropagation(); setOpen(false); // the list closes, not the window
          }
        }} />
      {shown && (
        <ul id={listId} className="address-suggestions" role="listbox" aria-label="Addresses to choose from">
          {items.map((s, i) => (
            <li key={s.address} id={`${listId}-${String(i)}`} role="option" aria-selected={i === current}
              // Before the box loses focus, so the choice is not lost.
              onMouseDown={(e) => { e.preventDefault(); choose(s.address); }}>
              {s.name ? <><strong>{s.name}</strong> <span className="muted">{s.address}</span></> : s.address}
              {s.detail && <span className="muted"> · {s.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

// To, Cc and Bcc as Outlook fills them: typing part of an address or a name
// suggests the people in your own mail (the one typed exactly, then those it
// starts, then the rest, most written to first); choosing one puts it in,
// ready for the next. Several addresses are separated by commas. A complete
// address typed is never swapped for someone else's by Enter, and Tab moves
// on to the next box as usual.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type InputHTMLAttributes, useId, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { useDebounced } from "../useDebounced";

type Suggestion = Schemas["OutlookAddress"];

/** Whether text is a whole email address (not part of one being typed). */
export function completeAddress(text: string): boolean {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(text);
}

/** The suggestions for typed: the address typed exactly first, then those
 * whose address or a word of whose name starts with it, then the rest (each
 * group as the server ranked it: most written to first). */
export function ranked(items: Suggestion[], typed: string): Suggestion[] {
  const t = typed.trim().toLowerCase();
  const rank = (s: Suggestion) => {
    if (s.address === t) return 0;
    const words = (s.name ?? "").toLowerCase().split(/\s+/);
    return s.address.startsWith(t) || words.some((w) => w.startsWith(t)) ? 1 : 2;
  };
  return items.map((s, i) => ({ s, i, r: rank(s) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.s);
}

/** What is being typed: the part after the last comma or semicolon. */
export function typedAddress(value: string): string {
  return value.split(/[,;]/).pop()?.trim() ?? "";
}

/** The value with what is being typed replaced by the chosen address. */
export function withAddress(value: string, address: string): string {
  const cut = Math.max(value.lastIndexOf(","), value.lastIndexOf(";"));
  const before = cut < 0 ? "" : `${value.slice(0, cut + 1).trimEnd()} `;
  return `${before}${address}, `;
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: string; onChange: (value: string) => void };

export function OutlookAddressInput({ value, onChange, ...input }: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [moved, setMoved] = useState(false); // a suggestion was picked with the arrow keys
  const typed = typedAddress(value);
  const asked = useDebounced(typed, 200); // one question when typing pauses, not one per key
  const already = new Set(value.split(/[,;\s]+/).map((a) => a.trim().toLowerCase()).filter(Boolean));
  const suggestions = useQuery({
    queryKey: ["outlook", "addresses", asked.toLowerCase()],
    queryFn: async ({ signal }) => unwrap(await api.GET("/v1/outlook/addresses", { params: { query: { q: asked } }, signal })).items,
    enabled: open && asked.length > 0,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
  const items = ranked((suggestions.data ?? []).filter((s) => !already.has(s.address) || s.address === typed.toLowerCase()), typed);
  const shown = open && typed.length > 0 && items.length > 0;
  const choose = (address: string) => { onChange(withAddress(value, address)); setAt(0); setMoved(false); };
  return (
    <span className="address-input">
      <input {...input} value={value} autoComplete="off" role="combobox" aria-expanded={shown} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={shown ? `${listId}-${String(Math.min(at, items.length - 1))}` : undefined}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setAt(0); setMoved(false); }}
        onBlur={() => { setOpen(false); }}
        onKeyDown={(e) => {
          if (!shown) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setMoved(true);
            setAt((i) => (i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            // A whole address typed stays itself unless another was picked with the arrows.
            const pick = completeAddress(typed) && !moved ? typed : items[Math.min(at, items.length - 1)]?.address;
            if (pick) choose(pick);
          } else if (e.key === "Tab") {
            setOpen(false); // Tab moves on, keeping what was typed
          } else if (e.key === "Escape") {
            e.preventDefault(); e.stopPropagation(); setOpen(false); // the list closes, not the window
          }
        }} />
      {shown && (
        <ul id={listId} className="address-suggestions" role="listbox" aria-label="Addresses you have emailed">
          {items.map((s, i) => (
            <li key={s.address} id={`${listId}-${String(i)}`} role="option" aria-selected={i === Math.min(at, items.length - 1)}
              // Before the box loses focus, so the choice is not lost.
              onMouseDown={(e) => { e.preventDefault(); choose(s.address); }}>
              {s.name ? <><strong>{s.name}</strong> <span className="muted">{s.address}</span></> : s.address}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

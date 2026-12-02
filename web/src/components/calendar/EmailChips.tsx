// An invite's people as chips, the box remembering who to invite as Outlook
// does: typing part of an address or a name lists the people you wrote to or
// heard from, those on your appointments and your client contacts; the arrows and
// Enter (or a click) choose one, and a whole address typed is never swapped
// for someone else's. Enter, comma or Tab adds what was typed; Escape closes
// the list, not the window.
import { useId, useState } from "react";

import { completeAddress, useAddressSuggestions } from "../addressSuggestions";

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

/** People as chips; typing an address and Enter, comma or Tab adds it. */
export function EmailChips({ emails, onChange, disabled, invalid, label = "Attendees", placeholder = "Invite attendees", optional = false }: {
  emails: string[]; onChange: (e: string[]) => void; disabled?: boolean; invalid?: boolean; label?: string; placeholder?: string; optional?: boolean;
}) {
  const listId = useId();
  const [draft, setDraft] = useState("");
  const [bad, setBad] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [moved, setMoved] = useState(false); // a suggestion was picked with the arrow keys
  const typed = draft.trim();
  const items = useAddressSuggestions(typed, open && !disabled, emails);
  const shown = open && typed.length > 0 && items.length > 0;
  const current = Math.min(at, items.length - 1);
  // Addresses become chips, once each; anything else stays typed, and is named.
  const add = (input: HTMLInputElement) => {
    const words = draft.split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean);
    const known = new Set(emails.map((e) => e.toLowerCase()));
    const good: string[] = [];
    const wrong: string[] = [];
    for (const e of words) {
      if (!EMAIL.test(e)) wrong.push(e);
      else if (!known.has(e.toLowerCase())) { known.add(e.toLowerCase()); good.push(e); }
    }
    if (good.length) onChange([...emails, ...good]);
    input.setCustomValidity(wrong.length ? "Correct or remove the invalid addresses." : "");
    setBad(wrong);
    setDraft(wrong.join(" "));
  };
  const choose = (input: HTMLInputElement, address: string) => {
    if (!emails.some((e) => e.toLowerCase() === address)) onChange([...emails, address]);
    input.setCustomValidity("");
    setDraft(""); setBad([]); setAt(0); setMoved(false);
  };
  // The suggestion Enter or Tab takes: none for a whole address typed, unless another was picked with the arrows.
  const picked = () => (shown && (moved || !completeAddress(typed)) ? items[current]?.address : undefined);
  return (
    <div className="chips-input">
      {emails.map((e) => (
        <span key={e} className={`person-chip${optional ? " optional" : ""}`}>{e}
          {!disabled && <button type="button" aria-label={`Remove ${e}`} onClick={() => { onChange(emails.filter((x) => x !== e)); }}>×</button>}
        </span>
      ))}
      <input aria-label={label} placeholder={emails.length ? "" : placeholder} value={draft} disabled={disabled} type="text" autoComplete="off"
        role="combobox" aria-expanded={shown} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={shown ? `${listId}-${String(current)}` : undefined}
        aria-invalid={invalid || bad.length > 0 ? true : undefined}
        onChange={(e) => {
          const value = e.currentTarget.value;
          setDraft(value);
          setBad([]);
          setOpen(true); setAt(0); setMoved(false);
          // Native form validation also guards submits while the field still has focus.
          e.currentTarget.setCustomValidity(value.trim() ? "Add the addresses or clear this field before sending." : "");
        }} onBlur={(e) => { setOpen(false); add(e.currentTarget); }}
        onKeyDown={(e) => {
          if (shown && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setMoved(true);
            setAt((i) => (Math.min(i, items.length - 1) + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
            return;
          }
          if (shown && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); return; } // the list closes, not the window
          const pick = e.key === "Enter" || e.key === "Tab" ? picked() : undefined;
          if (pick) { if (e.key === "Enter") e.preventDefault(); choose(e.currentTarget, pick); return; }
          if ((e.key === "Enter" || e.key === "," || e.key === ";" || e.key === "Tab") && draft.trim()) { if (e.key !== "Tab") e.preventDefault(); add(e.currentTarget); }
          if (e.key === "Backspace" && !draft && emails.length) onChange(emails.slice(0, -1));
        }} />
      {shown && (
        <ul id={listId} className="address-suggestions" role="listbox" aria-label="People to invite">
          {items.map((s, i) => (
            <li key={s.address} id={`${listId}-${String(i)}`} role="option" aria-selected={i === current}
              // Before the box loses focus, so the choice is not lost.
              onMouseDown={(e) => {
                e.preventDefault();
                const input = e.currentTarget.closest(".chips-input")?.querySelector("input");
                if (input) choose(input, s.address);
              }}>
              {s.name ? <><strong>{s.name}</strong> <span className="muted">{s.address}</span></> : s.address}
              {s.detail && <span className="muted"> · {s.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      {bad.length > 0 && <small className="error chips-error" role="alert">Not an email address: {bad.join(", ")}</small>}
    </div>
  );
}

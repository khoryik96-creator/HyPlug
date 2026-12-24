import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { useCalmRemovals } from "./calmRemovals";
import { useUsedValues } from "./useUsedValues";

/** The longest tag the API takes. */
const LONGEST = 60;
const clean = (label: string) => label.trim().replace(/\s+/g, " ");
const has = (labels: string[], label: string) => labels.some((l) => l.toLowerCase() === label.toLowerCase());

/**
 * Tags changed in place: chips with a remove button, and "+ Add", which opens
 * a small box. Type one and press Enter or a comma to add it (the box stays
 * for the next; going elsewhere on the page adds it too), or pick one used
 * before (↓ and ↑ go through them), so everyone spells them the same way.
 * Escape closes the box and adds nothing. children: what the row ends with
 * ("Saved").
 */
export function LabelInput({ value, onChange, children }: { value: string[]; onChange: (labels: string[]) => void; children?: ReactNode }) {
  // How far along the row "+ Add" was when pressed: the box stays there while chips push the button on. null: closed.
  const [at, setAt] = useState<number | null>(null);
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = at !== null;
  const calm = useCalmRemovals();
  const add = (labels: string[]) => {
    const all = [...value];
    for (const label of labels.map(clean)) if (label !== "" && !has(all, label)) all.push(label);
    if (all.length > value.length) onChange(all);
  };
  const close = () => { setAt(null); setText(""); };
  const pick = (label: string) => { add([label]); close(); button.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (e.target instanceof Node && !box.current?.contains(e.target)) { add([text]); close(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("focusin", away); // out of it with Tab
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("focusin", away); };
  });
  const keys = (e: KeyboardEvent) => {
    if (!open || e.nativeEvent.isComposing) return; // an input method's own Escape and arrows
    if (e.key === "Escape") { e.stopPropagation(); close(); button.current?.focus(); }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("input, .fav-pick")];
    e.preventDefault();
    stops[stops.findIndex((s) => s === e.target) + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
  };
  return (
    <div className="quick-edit label-input" onClickCapture={calm}>
      {value.map((v) => (
        <span key={v} className="chip">{v}
          <button type="button" className="chip-x" aria-label={`Remove ${v}`} onClick={() => { onChange(value.filter((x) => x !== v)); }}>×</button>
        </span>
      ))}
      <div className="fav-dropdown-add" ref={box} onKeyDown={keys}>
        <div className="fav-dropdown inline">
          <button ref={button} type="button" className="fav-button" aria-label="Add a tag" aria-haspopup="true" aria-expanded={open}
            onClick={(e) => { if (open) { add([text]); close(); } else setAt(e.currentTarget.offsetLeft); }}>
            <span>+ Add</span><span aria-hidden="true" className="multi-caret">▾</span>
          </button>
          {open && (
            <div className="fav-menu" style={{ "--at": `${String(at)}px` } as CSSProperties}>
              <input className="multi-filter" type="text" aria-label="A new tag, or one used before" placeholder="Type a tag, then Enter" autoComplete="off"
                value={text} autoFocus
                onChange={(e) => {
                  const typed = e.target.value.split(","); // what stands before a comma is added, the rest is still being typed
                  setText(Array.from(typed.pop()?.trimStart() ?? "").slice(0, LONGEST).join("")); // not maxLength: that would cut a pasted list short
                  add(typed);
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  add([text]);
                  setText("");
                }} />
              <UsedLabels typed={clean(text)} value={value} onPick={pick} />
            </div>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

/** What can be added with a click: what is typed, when it is new, and the ones used before that match it (asked for only once the box is open). */
function UsedLabels({ typed, value, onPick }: { typed: string; value: string[]; onPick: (label: string) => void }) {
  const used = useUsedValues().tags;
  const found = used.filter((t) => !has(value, t) && t.toLowerCase().includes(typed.toLowerCase())).slice(0, 200);
  const row = (label: string, text = label) => <li key={text} className="fav-row"><button type="button" className="fav-pick" onClick={() => { onPick(label); }}>{text}</button></li>;
  return (
    <div className="fav-options">
      {typed !== "" && has(value, typed) && <p className="muted small fav-none">{typed} is one of theirs already.</p>}
      {typed !== "" && !has([...value, ...found], typed) && <ul>{row(typed, `+ Add “${typed}”`)}</ul>}
      {found.length > 0 && <><p className="fav-group">Used before</p><ul aria-label="Used before">{found.map((t) => row(t))}</ul></>}
    </div>
  );
}

/** Tags or skills as read-only chips. */
export function Chips({ labels }: { labels: string[] }) {
  if (labels.length === 0) return <>—</>;
  return <span className="chips">{labels.map((l) => <span key={l} className="chip">{l}</span>)}</span>;
}
